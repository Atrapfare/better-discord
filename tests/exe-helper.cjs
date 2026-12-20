"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const projectRoot = path.join(__dirname, "..");
let builtExe = null;

// Baut die EXE einmal pro Testprozess in ein temporaeres Verzeichnis.
function buildExe() {
    if (builtExe) return builtExe;

    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "Stream Quality Exe "));
    const output = path.join(directory, "StreamQualityUnlocker.exe");
    const result = spawnSync("powershell.exe", [
        "-NoProfile",
        "-ExecutionPolicy", "Bypass",
        "-File", path.join(projectRoot, "scripts", "build-exe.ps1"),
        "-OutputPath", output
    ], { encoding: "utf8", windowsHide: true, timeout: 120000 });

    if (result.error) throw result.error;
    if (result.status !== 0) {
        throw new Error(`EXE-Build fehlgeschlagen:\n${result.stdout}\n${result.stderr}`);
    }

    process.on("exit", () => fs.rmSync(directory, { recursive: true, force: true }));
    builtExe = output;
    return output;
}

function runExe(args, options = {}) {
    const result = spawnSync(buildExe(), args, {
        encoding: "utf8",
        windowsHide: true,
        timeout: 30000,
        ...options
    });

    if (result.error) throw result.error;
    return {
        code: result.status,
        output: `${result.stdout}\n${result.stderr}`
    };
}

module.exports = { buildExe, runExe, projectRoot };
