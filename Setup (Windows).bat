@echo off
rem Circle Chase on Windows: double-click this file. It does everything, from a fresh clone to the
rem app open in your browser:
rem   1. Node.js: uses this computer's own Node if it is recent enough, otherwise downloads the
rem      official one into .tools\node inside this folder (no admin rights, nothing installed
rem      system-wide). scripts\install-node.ps1 does the download.
rem   2. Packages: installs them (npm ci) the first time, and again whenever package-lock.json changes.
rem   3. Starts the local database (Convex) and the app, then opens http://localhost:5173.
rem Later double-clicks skip what is already done and just start it. Leave the window open while you
rem use the app; close it or press Ctrl+C to stop.

setlocal EnableExtensions
cd /d "%~dp0"
title Circle Chase
set "LOCAL_NODE=%~dp0.tools\node"
rem The packages accept Node 22.17+ (22.x), 24.x or 26 and later.
set "NODE_CHECK=const v=process.versions.node.split('.').map(Number);process.exit((v[0]==22&&v[1]>=17)||v[0]==24||v[0]>=26?0:1)"
rem Exit code 1 when the packages need installing: none yet, or package-lock.json changed since.
set "PACKAGES_CHECK=const f=require('fs');try{process.exit(f.statSync('package-lock.json').mtimeMs>f.statSync('node_modules/.package-lock.json').mtimeMs?1:0)}catch{process.exit(1)}"

echo Circle Chase setup (%CD%)
echo.

rem 1. Node.js
if not exist "%LOCAL_NODE%\node.exe" goto :system_node
"%LOCAL_NODE%\node.exe" -e "%NODE_CHECK%" >nul 2>nul && goto :use_local_node

:system_node
where node >nul 2>nul || goto :install_node
node -e "%NODE_CHECK%" >nul 2>nul && goto :node_ready

:install_node
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install-node.ps1"
if errorlevel 1 goto :failed
"%LOCAL_NODE%\node.exe" -e "%NODE_CHECK%" >nul 2>nul || (set "REASON=the downloaded Node.js does not run on this computer." & goto :failed)

:use_local_node
set "PATH=%LOCAL_NODE%;%PATH%"

:node_ready
for /f "delims=" %%v in ('node -v') do echo Node.js %%v

rem 2. Packages
node -e "%PACKAGES_CHECK%" && goto :start
echo Installing packages (a minute or two the first time)...
call npm ci --no-audit --no-fund
if errorlevel 1 (set "REASON=installing the packages failed. The reason is in the lines above." & goto :failed)

rem 3. Database and app, until this window closes.
:start
echo.
node scripts\start.mjs %*
if errorlevel 1 (set "REASON=the database or the app stopped. The reason is in the lines above." & goto :failed)
exit /b 0

:failed
echo.
if defined REASON (echo Setup stopped: %REASON%) else (echo Setup stopped. The reason is in the lines above.)
echo.
pause
exit /b 1
