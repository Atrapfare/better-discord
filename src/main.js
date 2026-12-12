"use strict";

const path = require("path");
const electron = require("electron");

const bootstrapDirectory = require.main.path;
const originalAsar = path.join(path.dirname(bootstrapDirectory), "_app.asar");
const originalPackage = require(path.join(originalAsar, "package.json"));
const originalMain = path.join(originalAsar, originalPackage.main);

require.main.filename = originalMain;
electron.app.setAppPath(originalAsar);

class BrowserWindow extends electron.BrowserWindow {
    constructor(options) {
        const preload = options?.webPreferences?.preload;
        if (options?.title && typeof preload === "string" && preload.length > 0) {
            process.env.STREAM_QUALITY_ORIGINAL_PRELOAD = preload;
            options.webPreferences.preload = path.join(__dirname, "preload.js");
            options.webPreferences.sandbox = false;
        }

        super(options);
    }
}

Object.defineProperty(BrowserWindow, "name", { value: "BrowserWindow" });

const electronPath = require.resolve("electron");
delete require.cache[electronPath].exports;
require.cache[electronPath].exports = {
    ...electron,
    BrowserWindow
};

console.log("[StreamQuality] Eigener Hook aktiv; originales Discord wird geladen.");
require(originalMain);
