"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { runExe } = require("./exe-helper.cjs");

const projectRoot = path.join(__dirname, "..");
const manager = path.join(projectRoot, "scripts", "StreamQualityManager.ps1");
const windowsOnly = { skip: process.platform !== "win32" };

function makeRoot() {
    return fs.mkdtempSync(path.join(os.tmpdir(), "Stream Quality Installer "));
}

function addVersion(root, version, originalContent) {
    const resources = path.join(root, `app-${version}`, "resources");
    fs.mkdirSync(resources, { recursive: true });
    fs.writeFileSync(path.join(resources, "app.asar"), originalContent);
    return resources;
}

function runPowerShell(root, action) {
    const result = spawnSync("powershell.exe", [
        "-NoProfile",
        "-ExecutionPolicy", "Bypass",
        "-File", manager,
        "-Action", action,
        "-DiscordRoot", root,
        "-SkipProcessCheck"
    ], {
        encoding: "utf8",
        windowsHide: true,
        timeout: 30000
    });

    if (result.error) throw result.error;
    return {
        code: result.status,
        output: `${result.stdout}\n${result.stderr}`
    };
}

function runExeManager(root, action) {
    return runExe([action.toLowerCase(), "--discord-root", root, "--skip-process-check"]);
}

function assertCopied(sourceName, destination) {
    assert.equal(fs.readFileSync(destination, "utf8"), fs.readFileSync(path.join(projectRoot, "src", sourceName), "utf8"));
}

test("PowerShell-Datei hat keine Parserfehler", windowsOnly, () => {
    const escaped = manager.replaceAll("'", "''");
    const command = `$tokens=$null; $errors=$null; [void][System.Management.Automation.Language.Parser]::ParseFile('${escaped}',[ref]$tokens,[ref]$errors); if($errors.Count -gt 0){$errors | ForEach-Object { Write-Error $_.Message }; exit 1}`;
    const result = spawnSync("powershell.exe", ["-NoProfile", "-Command", command], { encoding: "utf8" });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

// Dieselben Szenarien laufen gegen das PowerShell-Skript und gegen die EXE.
for (const [name, runManager] of [["PowerShell", runPowerShell], ["EXE", runExeManager]]) {
    test(`${name}: Installieren, Reparieren und Deinstallieren stellen das Original exakt wieder her`, windowsOnly, t => {
        const root = makeRoot();
        t.after(() => fs.rmSync(root, { recursive: true, force: true }));
        const resources = addVersion(root, "1.0.9273", "original-discord-9273");
        const original = path.join(resources, "app.asar");
        const backup = path.join(resources, "_app.asar");
        const app = path.join(resources, "app");
        const runtime = path.join(app, "stream-quality");

        let result = runManager(root, "Install");
        assert.equal(result.code, 0, result.output);
        assert.equal(fs.readFileSync(backup, "utf8"), "original-discord-9273");
        assert.equal(fs.existsSync(original), false);
        assertCopied("bootstrap.js", path.join(app, "index.js"));
        assertCopied("bootstrap-package.json", path.join(app, "package.json"));
        for (const name of ["main.js", "preload.js", "renderer.js"]) {
            assertCopied(name, path.join(runtime, name));
        }
        assert.equal(JSON.parse(fs.readFileSync(path.join(runtime, "installation.json"), "utf8")).id, "StreamQualityUnlocker");

        fs.writeFileSync(path.join(runtime, "renderer.js"), "beschaedigt");
        result = runManager(root, "Install");
        assert.equal(result.code, 0, result.output);
        assertCopied("renderer.js", path.join(runtime, "renderer.js"));
        assert.equal(fs.readFileSync(backup, "utf8"), "original-discord-9273");

        result = runManager(root, "Status");
        assert.equal(result.code, 0, result.output);
        assert.match(result.output, /INSTALLIERT/);

        result = runManager(root, "Uninstall");
        assert.equal(result.code, 0, result.output);
        assert.equal(fs.readFileSync(original, "utf8"), "original-discord-9273");
        assert.equal(fs.existsSync(backup), false);
        assert.equal(fs.existsSync(app), false);

        result = runManager(root, "Status");
        assert.match(result.output, /NICHT INSTALLIERT/);
    });

    test(`${name}: Ein Host-Update wird erkannt; Deinstallation bereinigt alte und neue eigene Versionen`, windowsOnly, t => {
        const root = makeRoot();
        t.after(() => fs.rmSync(root, { recursive: true, force: true }));
        const oldResources = addVersion(root, "1.0.9273", "original-9273");
        assert.equal(runManager(root, "Install").code, 0);

        const newResources = addVersion(root, "1.0.9274", "original-9274");
        let result = runManager(root, "Status");
        assert.match(result.output, /app-1\.0\.9274: NICHT INSTALLIERT/);
        assert.match(result.output, /app-1\.0\.9273: INSTALLIERT/);

        result = runManager(root, "Install");
        assert.equal(result.code, 0, result.output);
        assert.equal(fs.existsSync(path.join(newResources, "app", "stream-quality", "installation.json")), true);

        result = runManager(root, "Uninstall");
        assert.equal(result.code, 0, result.output);
        assert.equal(fs.readFileSync(path.join(oldResources, "app.asar"), "utf8"), "original-9273");
        assert.equal(fs.readFileSync(path.join(newResources, "app.asar"), "utf8"), "original-9274");
        assert.equal(fs.existsSync(path.join(oldResources, "app")), false);
        assert.equal(fs.existsSync(path.join(newResources, "app")), false);
    });

    test(`${name}: Fremdes _app.asar wird weder ueberschrieben noch deinstalliert`, windowsOnly, t => {
        const root = makeRoot();
        t.after(() => fs.rmSync(root, { recursive: true, force: true }));
        const resources = addVersion(root, "1.0.9273", "fremder-bootstrap");
        fs.writeFileSync(path.join(resources, "_app.asar"), "fremdes-original-backup");

        const result = runManager(root, "Install");
        assert.equal(result.code, 1, result.output);
        assert.equal(fs.readFileSync(path.join(resources, "app.asar"), "utf8"), "fremder-bootstrap");
        assert.equal(fs.readFileSync(path.join(resources, "_app.asar"), "utf8"), "fremdes-original-backup");
        assert.equal(fs.existsSync(path.join(resources, "app")), false);
        assert.match(runManager(root, "Status").output, /FREMDE MODIFIKATION/);
        assert.equal(runManager(root, "Uninstall").code, 0);
        assert.equal(fs.readFileSync(path.join(resources, "app.asar"), "utf8"), "fremder-bootstrap");
    });

    test(`${name}: Fremdes app-Verzeichnis bleibt unangetastet`, windowsOnly, t => {
        const root = makeRoot();
        t.after(() => fs.rmSync(root, { recursive: true, force: true }));
        const resources = addVersion(root, "1.0.9273", "original");
        const app = path.join(resources, "app");
        fs.mkdirSync(app);
        fs.writeFileSync(path.join(app, "index.js"), "fremde-modifikation");

        const result = runManager(root, "Install");
        assert.equal(result.code, 1, result.output);
        assert.equal(fs.readFileSync(path.join(app, "index.js"), "utf8"), "fremde-modifikation");
        assert.equal(fs.readFileSync(path.join(resources, "app.asar"), "utf8"), "original");
    });

    test(`${name}: Fehlendes Original-Backup verhindert eine destruktive Deinstallation`, windowsOnly, t => {
        const root = makeRoot();
        t.after(() => fs.rmSync(root, { recursive: true, force: true }));
        const resources = addVersion(root, "1.0.9273", "original");
        assert.equal(runManager(root, "Install").code, 0);
        fs.rmSync(path.join(resources, "_app.asar"));

        const result = runManager(root, "Uninstall");
        assert.equal(result.code, 1, result.output);
        assert.equal(fs.existsSync(path.join(resources, "app", "stream-quality", "installation.json")), true);
    });
}
