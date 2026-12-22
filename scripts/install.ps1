$ErrorActionPreference = "Stop"

$Version = if ($env:HELEN_VERSION) { $env:HELEN_VERSION } else { "2.1.0" }
Write-Host "Installing HELEN CLI v$Version..."

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Error "Error: Node.js (v18+) is required to run HELEN."
    exit 1
}

npm install -g "helen-cli@$Version"
Write-Host "HELEN CLI installed successfully!" -ForegroundColor Green
Write-Host "Run 'helen --help' to get started."

# Offer to set this computer up, when a person is there to answer and this version can.
if ([Environment]::UserInteractive -and -not [Console]::IsInputRedirected -and ((helen --help | Out-String) -match "conectar")) {
    if ((Read-Host "Conectar este ordenador con Helen en la web ahora? (s/N)") -match "^[sS]") { helen conectar }
}
