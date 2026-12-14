@echo off
cd /d "%~dp0"
if not exist node_modules\ws\package.json call npm.cmd ci --omit=dev --ignore-scripts
if errorlevel 1 goto fail
node cli.js start --open
if not errorlevel 1 exit /b
:fail
pause
