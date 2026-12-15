@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules\@modelcontextprotocol\sdk\package.json goto deps
if not exist node_modules\zod\package.json goto deps
if not exist node_modules\ws\package.json goto deps
if not exist node_modules\playwright-core\package.json goto deps
if exist node_modules\qrcode-generator\package.json goto start
:deps
call npm.cmd ci --omit=dev --ignore-scripts
if errorlevel 1 goto fail
:start
node cli.js start --mcp-local --dot-web --agent-tools --port 47889 --data data/mcp-lab --open
if not errorlevel 1 exit /b
:fail
pause
exit /b 1
