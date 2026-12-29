# Launch Desktop Software (Electron auto-starts Backend & Frontend)
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Write-Host "Launching AI Social Media Automation Desktop Application..." -ForegroundColor Cyan
Set-Location "$root\desktop"
npm start
