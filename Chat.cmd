@echo off
cd /d "%~dp0"
if not exist node_modules\ws\package.json goto deps
if not exist node_modules\playwright-core\package.json goto deps
if exist node_modules\qrcode-generator\dist\qrcode.mjs goto start
:deps
call npm.cmd ci --omit=dev --ignore-scripts
if errorlevel 1 goto fail
:start
node cli.js start --open
if not errorlevel 1 exit /b
:fail
pause
