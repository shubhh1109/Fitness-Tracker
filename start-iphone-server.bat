@echo off
title Fitness Tracker - iPhone Local Installer Server
cd /d "%~dp0"
echo.
echo ============================================================
echo   Fitness Tracker (iPhone PWA) - Local Wi-Fi Server
echo ============================================================
echo.
echo Your PC IP address(es) on Wi-Fi/LAN:
powershell -NoProfile -Command "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notlike '*Loopback*' -and $_.IPAddress -notlike '169.254.*' } | ForEach-Object { Write-Host ('  -> http://' + $_.IPAddress + ':8080') -ForegroundColor Cyan }"
echo.
echo Steps on your iPhone (same Wi-Fi):
echo   1. Open Safari and enter the http://... address shown above
echo   2. Tap the Share icon -> "Add to Home Screen" -> Add
echo   3. Open "Fitness Tracker" from Home Screen (works 100%% offline!)
echo.
echo Press Ctrl+C when done to stop this server.
echo.
python -m http.server 8080 --bind 0.0.0.0
pause
