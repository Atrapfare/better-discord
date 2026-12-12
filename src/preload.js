"use strict";

const fs = require("fs");
const path = require("path");
const { webFrame } = require("electron");

const originalPreload = process.env.STREAM_QUALITY_ORIGINAL_PRELOAD;
delete process.env.STREAM_QUALITY_ORIGINAL_PRELOAD;

try {
    const rendererSource = fs.readFileSync(path.join(__dirname, "renderer.js"), "utf8");
    const execution = webFrame.executeJavaScript(rendererSource);
    execution?.catch(error => {
        console.error("[StreamQuality] Renderer konnte nicht ausgefuehrt werden:", error);
    });
} catch (error) {
    console.error("[StreamQuality] Renderer konnte nicht geladen werden:", error);
} finally {
    if (originalPreload) {
        require(originalPreload);
    } else {
        console.error("[StreamQuality] Originales Discord-Preload wurde nicht uebergeben.");
    }
}
