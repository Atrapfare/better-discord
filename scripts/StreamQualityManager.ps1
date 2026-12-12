[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("Install", "Uninstall", "Status")]
    [string]$Action,

    [string]$DiscordRoot = (Join-Path $env:LOCALAPPDATA "Discord"),

    # Nur fuer automatisierte Tests mit einem kuenstlichen Discord-Verzeichnis.
    [switch]$SkipProcessCheck
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$PayloadSource = Join-Path $ProjectRoot "src"
$InstallationId = "StreamQualityUnlocker"
$PayloadVersion = "1.0.0"
$RuntimeFiles = @("main.js", "preload.js", "renderer.js")

function Write-Status {
    param([string]$Message)
    Write-Host "[StreamQuality] $Message"
}

function Get-DiscordVersions {
    if (-not (Test-Path -LiteralPath $DiscordRoot -PathType Container)) {
        return @()
    }

    return @(Get-ChildItem -LiteralPath $DiscordRoot -Directory -Filter "app-*" |
        Where-Object { $_.Name -match '^app-\d+\.\d+\.\d+$' } |
        Sort-Object -Property @{ Expression = { [version]$_.Name.Substring(4) }; Descending = $true })
}

function Get-RuntimeDirectory {
    param([string]$Resources)
    return Join-Path (Join-Path $Resources "app") "stream-quality"
}

function Test-OwnInstallation {
    param([string]$Resources)

    $marker = Join-Path (Get-RuntimeDirectory -Resources $Resources) "installation.json"
    if (-not (Test-Path -LiteralPath $marker -PathType Leaf)) {
        return $false
    }

    try {
        $data = Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json
        return $data.id -eq $InstallationId
    }
    catch {
        return $false
    }
}

function Assert-DiscordClosed {
    if ($SkipProcessCheck) {
        return
    }

    $running = @(Get-Process -Name "Discord" -ErrorAction SilentlyContinue)
    if ($running.Count -gt 0) {
        throw "Discord laeuft noch. Beende Discord vollstaendig und fuehre den Installer erneut aus."
    }
}

function Assert-Payload {
    $required = @("bootstrap.js", "bootstrap-package.json") + $RuntimeFiles
    foreach ($name in $required) {
        $path = Join-Path $PayloadSource $name
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
            throw "Projektdatei fehlt: $path"
        }
    }
}

function Copy-Payload {
    param([string]$Resources)

    $app = Join-Path $Resources "app"
    $runtime = Get-RuntimeDirectory -Resources $Resources
    New-Item -ItemType Directory -Path $runtime -Force | Out-Null

    Copy-Item -LiteralPath (Join-Path $PayloadSource "bootstrap.js") -Destination (Join-Path $app "index.js") -Force
    Copy-Item -LiteralPath (Join-Path $PayloadSource "bootstrap-package.json") -Destination (Join-Path $app "package.json") -Force

    foreach ($name in $RuntimeFiles) {
        Copy-Item -LiteralPath (Join-Path $PayloadSource $name) -Destination (Join-Path $runtime $name) -Force
    }

    foreach ($name in @("bootstrap.js", "bootstrap-package.json") + $RuntimeFiles) {
        $destinationName = switch ($name) {
            "bootstrap.js" { Join-Path $app "index.js" }
            "bootstrap-package.json" { Join-Path $app "package.json" }
            default { Join-Path $runtime $name }
        }

        $sourceHash = (Get-FileHash -LiteralPath (Join-Path $PayloadSource $name) -Algorithm SHA256).Hash
        $destinationHash = (Get-FileHash -LiteralPath $destinationName -Algorithm SHA256).Hash
        if ($sourceHash -ne $destinationHash) {
            throw "Dateipruefung fehlgeschlagen: $name"
        }
    }

    $marker = [ordered]@{
        id = $InstallationId
        version = $PayloadVersion
        installedAt = [DateTime]::UtcNow.ToString("o")
    } | ConvertTo-Json
    $markerPath = Join-Path $runtime "installation.json"
    [System.IO.File]::WriteAllText($markerPath, $marker, [System.Text.UTF8Encoding]::new($false))
}

function Install-Version {
    param([string]$VersionDirectory)

    $resources = Join-Path $VersionDirectory "resources"
    $app = Join-Path $resources "app"
    $original = Join-Path $resources "app.asar"
    $backup = Join-Path $resources "_app.asar"

    if (-not (Test-Path -LiteralPath $resources -PathType Container)) {
        throw "Discord-Ressourcen nicht gefunden: $resources"
    }

    if (Test-OwnInstallation -Resources $resources) {
        if (-not (Test-Path -LiteralPath $backup -PathType Leaf)) {
            throw "Eigene Installation gefunden, aber das Original-Backup fehlt: $backup"
        }

        Copy-Payload -Resources $resources
        Write-Status "Vorhandene Installation aktualisiert: $VersionDirectory"
        return
    }

    if (Test-Path -LiteralPath $app) {
        throw "Ein fremdes app-Verzeichnis ist vorhanden. Es wird nichts ueberschrieben: $app"
    }
    if (Test-Path -LiteralPath $backup) {
        throw "Ein vorhandenes _app.asar deutet auf eine andere Modifikation hin. Es wird nichts ueberschrieben: $backup"
    }
    if (-not (Test-Path -LiteralPath $original -PathType Leaf)) {
        throw "Originales app.asar nicht gefunden: $original"
    }

    Move-Item -LiteralPath $original -Destination $backup
    try {
        Copy-Payload -Resources $resources
    }
    catch {
        if (Test-Path -LiteralPath $app) {
            Remove-Item -LiteralPath $app -Recurse -Force
        }
        Move-Item -LiteralPath $backup -Destination $original
        throw
    }

    Write-Status "Installation abgeschlossen: $VersionDirectory"
}

function Uninstall-Version {
    param([string]$VersionDirectory)

    $resources = Join-Path $VersionDirectory "resources"
    $app = Join-Path $resources "app"
    $original = Join-Path $resources "app.asar"
    $backup = Join-Path $resources "_app.asar"

    if (-not (Test-Path -LiteralPath $backup -PathType Leaf)) {
        throw "Deinstallation abgebrochen: Original-Backup fehlt unter $backup"
    }
    if (Test-Path -LiteralPath $original) {
        throw "Deinstallation abgebrochen: app.asar existiert unerwartet neben der eigenen Installation."
    }

    $staged = Join-Path $resources ("app.stream-quality-remove-" + [Guid]::NewGuid().ToString("N"))
    Move-Item -LiteralPath $app -Destination $staged
    try {
        Move-Item -LiteralPath $backup -Destination $original
    }
    catch {
        Move-Item -LiteralPath $staged -Destination $app
        throw
    }

    Remove-Item -LiteralPath $staged -Recurse -Force
    Write-Status "Original wiederhergestellt: $VersionDirectory"
}

try {
    $versions = @(Get-DiscordVersions)

    switch ($Action) {
        "Status" {
            if ($versions.Count -eq 0) {
                Write-Status "Keine Discord-Stable-Installation gefunden unter $DiscordRoot"
                break
            }

            foreach ($version in $versions) {
                $resources = Join-Path $version.FullName "resources"
                if (Test-OwnInstallation -Resources $resources) {
                    Write-Status "$($version.Name): INSTALLIERT"
                }
                elseif ((Test-Path -LiteralPath (Join-Path $resources "app")) -or (Test-Path -LiteralPath (Join-Path $resources "_app.asar"))) {
                    Write-Status "$($version.Name): FREMDE MODIFIKATION ODER BACKUP"
                }
                else {
                    Write-Status "$($version.Name): NICHT INSTALLIERT"
                }
            }
        }

        "Install" {
            if ($versions.Count -eq 0) {
                throw "Keine Discord-Stable-Installation gefunden unter $DiscordRoot"
            }

            Assert-Payload
            Assert-DiscordClosed
            Install-Version -VersionDirectory $versions[0].FullName
            Write-Status "Discord kann jetzt gestartet werden."
        }

        "Uninstall" {
            $ownVersions = @($versions | Where-Object {
                Test-OwnInstallation -Resources (Join-Path $_.FullName "resources")
            })

            if ($ownVersions.Count -eq 0) {
                Write-Status "Keine eigene Installation gefunden; es wurde nichts veraendert."
                break
            }

            Assert-DiscordClosed
            foreach ($version in $ownVersions) {
                Uninstall-Version -VersionDirectory $version.FullName
            }
        }
    }

    exit 0
}
catch {
    Write-Host "[StreamQuality] FEHLER: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
