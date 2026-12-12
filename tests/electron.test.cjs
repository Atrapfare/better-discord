"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sourceDirectory = path.join(__dirname, "..", "src");

function loadMain() {
    const events = [];
    const resourcesApp = path.join("C:\\fake", "resources", "app");
    const originalAsar = path.join("C:\\fake", "resources", "_app.asar");
    const originalPackage = path.join(originalAsar, "package.json");
    const originalMain = path.join(originalAsar, "original-main.js");

    class FakeBrowserWindow {
        constructor(options) {
            this.options = options;
            events.push(["window", options]);
        }
    }

    const electron = {
        app: {
            setAppPath(value) { events.push(["appPath", value]); }
        },
        BrowserWindow: FakeBrowserWindow
    };

    function fakeRequire(id) {
        if (id === "path") return path;
        if (id === "electron") return electron;
        if (id === originalPackage) return { main: "original-main.js" };
        if (id === originalMain) {
            events.push(["originalMain", id]);
            return {};
        }
        throw new Error(`Unerwartetes require: ${id}`);
    }

    fakeRequire.resolve = id => id;
    const electronCache = {};
    Object.defineProperty(electronCache, "exports", {
        configurable: true,
        get() { return electron; }
    });
    fakeRequire.cache = { electron: electronCache };
    fakeRequire.main = { path: resourcesApp, filename: path.join(resourcesApp, "index.js") };

    const process = { env: {} };
    const context = vm.createContext({
        require: fakeRequire,
        process,
        console: { log() {}, error() {} },
        __dirname: sourceDirectory
    });
    vm.runInContext(fs.readFileSync(path.join(sourceDirectory, "main.js"), "utf8"), context);

    return {
        events,
        originalAsar,
        originalMain,
        process,
        PatchedBrowserWindow: fakeRequire.cache.electron.exports.BrowserWindow
    };
}

test("Main laedt Discord original und ersetzt nur den Preload des Hauptfensters", () => {
    const harness = loadMain();
    assert.deepEqual(harness.events[0], ["appPath", harness.originalAsar]);
    assert.deepEqual(harness.events[1], ["originalMain", harness.originalMain]);

    const originalOptions = {
        title: "Discord",
        show: false,
        webPreferences: { preload: "C:\\discord\\preload.js", sandbox: true }
    };
    const window = new harness.PatchedBrowserWindow(originalOptions);

    assert.equal(window.options.show, false);
    assert.equal(window.options.webPreferences.preload, path.join(sourceDirectory, "preload.js"));
    assert.equal(window.options.webPreferences.sandbox, false);
    assert.equal(harness.process.env.STREAM_QUALITY_ORIGINAL_PRELOAD, "C:\\discord\\preload.js");

    const untouched = {
        webPreferences: { preload: "C:\\discord\\other-preload.js", sandbox: true }
    };
    new harness.PatchedBrowserWindow(untouched);
    assert.equal(untouched.webPreferences.preload, "C:\\discord\\other-preload.js");
    assert.equal(untouched.webPreferences.sandbox, true);
});

function loadPreload(options = {}) {
    const events = [];
    const errors = [];
    const originalPreload = "C:\\discord\\preload.js";
    const electron = {
        webFrame: {
            executeJavaScript(source) {
                events.push(["renderer", source]);
                if (options.throwOnExecute) throw new Error("Injection fehlgeschlagen");
                return { catch() {} };
            }
        }
    };

    function fakeRequire(id) {
        if (id === "fs") return fs;
        if (id === "path") return path;
        if (id === "electron") return electron;
        if (id === originalPreload) {
            events.push(["originalPreload", id]);
            return {};
        }
        throw new Error(`Unerwartetes require: ${id}`);
    }

    const process = { env: { STREAM_QUALITY_ORIGINAL_PRELOAD: originalPreload } };
    const context = vm.createContext({
        require: fakeRequire,
        process,
        console: { error(...args) { errors.push(args); } },
        __dirname: sourceDirectory
    });
    vm.runInContext(fs.readFileSync(path.join(sourceDirectory, "preload.js"), "utf8"), context);

    return { events, errors, process };
}

test("Preload injiziert den eigenen Renderer vor Discords originalem Preload", () => {
    const harness = loadPreload();
    assert.equal(harness.events[0][0], "renderer");
    assert.match(harness.events[0][1], /STREAM_OPTIONS_MARKER/);
    assert.deepEqual(harness.events[1], ["originalPreload", "C:\\discord\\preload.js"]);
    assert.equal("STREAM_QUALITY_ORIGINAL_PRELOAD" in harness.process.env, false);
});

test("Ein Renderer-Fehler verhindert Discords originales Preload nicht", () => {
    const harness = loadPreload({ throwOnExecute: true });
    assert.deepEqual(harness.events.at(-1), ["originalPreload", "C:\\discord\\preload.js"]);
    assert.equal(harness.errors.length, 1);
});
