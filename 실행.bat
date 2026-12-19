@echo off
cd /d "%~dp0"
where npm >nul 2>nul
if not errorlevel 1 (
  if not exist node_modules\vite (
    call npm ci
    if errorlevel 1 exit /b 1
  )
  call npm run build
  if errorlevel 1 exit /b 1
)
py -3 server.py
pause
