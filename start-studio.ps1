$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$env:ASTRO_TELEMETRY_DISABLED='1'
if (!(Test-Path .venv/Scripts/python.exe)) {
    python -m venv .venv
    .\.venv\Scripts\python -m pip install -r requirements.lock
    if ($LASTEXITCODE) {throw "Python installation failed"}
}
if (!(Test-Path node_modules/astro)) {
    npm.cmd ci
    if ($LASTEXITCODE) {throw "Node installation failed"}
}
npm.cmd run build
if ($LASTEXITCODE) {throw "Astro build failed"}
.\.venv\Scripts\python studio.py
