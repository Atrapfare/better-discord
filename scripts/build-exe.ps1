[CmdletBinding()]
param(
    [string]$OutputPath
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
if (-not $OutputPath) {
    $OutputPath = Join-Path (Join-Path $ProjectRoot "dist") "StreamQualityUnlocker.exe"
}
$OutputPath = [System.IO.Path]::GetFullPath($OutputPath)

# csc.exe des .NET Framework 4.x ist Teil von Windows; kein SDK noetig.
$compiler = @(
    (Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"),
    (Join-Path $env:WINDIR "Microsoft.NET\Framework\v4.0.30319\csc.exe")
) | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1

if (-not $compiler) {
    throw "csc.exe des .NET Framework 4.x wurde nicht gefunden."
}

$source = Join-Path $ProjectRoot "installer\StreamQualityUnlocker.cs"
$payload = @("bootstrap.js", "bootstrap-package.json", "main.js", "preload.js", "renderer.js")

$arguments = @("/nologo", "/target:exe", "/optimize+", "/platform:anycpu", "/out:$OutputPath")
foreach ($name in $payload) {
    $file = Join-Path (Join-Path $ProjectRoot "src") $name
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
        throw "Projektdatei fehlt: $file"
    }
    $arguments += "/resource:$file,payload/$name"
}
$arguments += $source

New-Item -ItemType Directory -Path (Split-Path -Parent $OutputPath) -Force | Out-Null
& $compiler @arguments
if ($LASTEXITCODE -ne 0) {
    throw "Kompilieren fehlgeschlagen (Exitcode $LASTEXITCODE)."
}

Write-Host "[StreamQuality] EXE erstellt: $OutputPath"
