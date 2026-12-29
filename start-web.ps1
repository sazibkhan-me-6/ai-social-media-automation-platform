# Launch Web Software (Backend + Next.js Frontend)
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Write-Host "Starting FastAPI Backend on http://localhost:8000 ..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\backend'; .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload"
Write-Host "Starting Next.js Web Admin Panel on http://localhost:3000 ..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\frontend'; npm run dev"
Write-Host "Web Software launched! Open http://localhost:3000 in your browser." -ForegroundColor Green
