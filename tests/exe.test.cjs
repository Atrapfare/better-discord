"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { runExe } = require("./exe-helper.cjs");

const windowsOnly = { skip: process.platform !== "win32" };

function makeDirectory(t) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "Stream Quality Exe Test "));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    return directory;
}

function addVersion(root, version, originalContent = "original") {
    const versionDirectory = path.join(root, `app-${version}`);
    const resources = path.join(versionDirectory, "resources");
    fs.mkdirSync(resources, { recursive: true });
    fs.writeFileSync(path.join(resources, "app.asar"), originalContent);
    return { versionDirectory, resources };
}

function addDesktopCore(versionDirectory, content) {
    const core = path.join(versionDirectory, "modules", "discord_desktop_core-1", "discord_desktop_core");
    fs.mkdirSync(core, { recursive: true });
    fs.writeFileSync(path.join(core, "index.js"), content);
}

function runWithRoot(root, args, options) {
    return runExe([...args, "--discord-root", root, "--skip-process-check"], options);
}

// Simuliert ein fremdes %LOCALAPPDATA%, damit nie das echte Discord angefasst wird.
function runWithLocalAppData(localAppData, args) {
    return runExe([...args, "--skip-process-check"], {
        env: { ...process.env, LOCALAPPDATA: localAppData }
    });
}

test("check meldet ein sauberes Discord als installierbar und veraendert nichts", windowsOnly, t => {
    const root = makeDirectory(t);
    const { versionDirectory, resources } = addVersion(root, "1.0.9273");
    addDesktopCore(versionDirectory, "module.exports = require('./core.asar');\n");

    const result = runWithRoot(root, ["check"]);
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /Installation möglich/);
    assert.match(result.output, /Schreibrechte/);
    assert.doesNotMatch(result.output, /WARNUNG|FEHLER/);
    assert.equal(fs.readFileSync(path.join(resources, "app.asar"), "utf8"), "original");
    assert.deepEqual(fs.readdirSync(resources), ["app.asar"]);
});

test("check erkennt Vencord namentlich und blockiert die Installation", windowsOnly, t => {
    const root = makeDirectory(t);
    const { resources } = addVersion(root, "1.0.9273", "vencord-bootstrap");
    fs.mkdirSync(path.join(resources, "app"));
    fs.writeFileSync(path.join(resources, "app", "index.js"), "require('C:/Users/x/Vencord/dist/patcher.js');");
    fs.writeFileSync(path.join(resources, "_app.asar"), "original");

    const result = runWithRoot(root, ["check"]);
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /Fremde Modifikation gefunden: Vencord/);
    assert.match(result.output, /NICHT möglich/);
});

test("check warnt bei BetterDiscord im Desktop-Core, blockiert aber nicht", windowsOnly, t => {
    const root = makeDirectory(t);
    const { versionDirectory } = addVersion(root, "1.0.9273");
    addDesktopCore(versionDirectory, "require('C:/Users/x/AppData/Roaming/BetterDiscord/data/betterdiscord.asar');\nmodule.exports = require('./core.asar');");

    const result = runWithRoot(root, ["check"]);
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /WARNUNG.*BetterDiscord/);
});

test("check meldet ein verwaistes _app.asar und ein fehlendes Discord", windowsOnly, t => {
    const root = makeDirectory(t);
    const { resources } = addVersion(root, "1.0.9273");
    fs.writeFileSync(path.join(resources, "_app.asar"), "alt");

    let result = runWithRoot(root, ["check"]);
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /_app\.asar ohne passenden app-Ordner/);

    result = runWithRoot(path.join(root, "gibt-es-nicht"), ["check"]);
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /Keine Discord-Version/);
});

test("PTB und Canary werden gefunden; bei mehreren Varianten ist --variant noetig", windowsOnly, t => {
    const localAppData = makeDirectory(t);
    const ptb = addVersion(path.join(localAppData, "DiscordPTB"), "1.0.1100", "ptb-original");
    const canary = addVersion(path.join(localAppData, "DiscordCanary"), "1.0.500", "canary-original");

    let result = runWithLocalAppData(localAppData, ["check"]);
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /Discord PTB - app-1\.0\.1100/);
    assert.match(result.output, /Discord Canary - app-1\.0\.500/);
    assert.ok(result.output.includes(localAppData), result.output);

    result = runWithLocalAppData(localAppData, ["install"]);
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /--variant/);
    assert.equal(fs.existsSync(path.join(ptb.resources, "app")), false);
    assert.equal(fs.existsSync(path.join(canary.resources, "app")), false);

    result = runWithLocalAppData(localAppData, ["install", "--variant", "canary"]);
    assert.equal(result.code, 0, result.output);
    assert.equal(fs.readFileSync(path.join(canary.resources, "_app.asar"), "utf8"), "canary-original");
    assert.equal(fs.existsSync(path.join(ptb.resources, "app")), false);

    result = runWithLocalAppData(localAppData, ["status"]);
    assert.match(result.output, /\[Discord Canary\] app-1\.0\.500: INSTALLIERT/);
    assert.match(result.output, /\[Discord PTB\] app-1\.0\.1100: NICHT INSTALLIERT/);

    result = runWithLocalAppData(localAppData, ["uninstall"]);
    assert.equal(result.code, 0, result.output);
    assert.equal(fs.readFileSync(path.join(canary.resources, "app.asar"), "utf8"), "canary-original");
});

test("Interaktives Menue: erst Analyse, dann Installation nach Auswahl", windowsOnly, t => {
    const root = makeDirectory(t);
    const { resources } = addVersion(root, "1.0.9273");

    let result = runWithRoot(root, [], { input: "0\n\n" });
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /Analyse läuft/);
    assert.equal(fs.existsSync(path.join(resources, "app")), false);

    result = runWithRoot(root, [], { input: "1\n\n" });
    assert.equal(result.code, 0, result.output);
    assert.ok(result.output.indexOf("Installation möglich") < result.output.indexOf("Installation abgeschlossen"), result.output);
    assert.equal(fs.readFileSync(path.join(resources, "_app.asar"), "utf8"), "original");

    result = runWithRoot(root, [], { input: "2\n\n" });
    assert.equal(result.code, 0, result.output);
    assert.equal(fs.readFileSync(path.join(resources, "app.asar"), "utf8"), "original");
});

test("Unbekannte Argumente werden abgelehnt", windowsOnly, () => {
    const result = runExe(["--kaputt"]);
    assert.equal(result.code, 2, result.output);
    assert.match(result.output, /Unbekanntes Argument/);
});
