@echo off
setlocal
cd /d "%~dp0"
node -e "const [major,minor]=process.versions.node.split('.').map(Number); if(major<22||(major===22&&minor<19))process.exit(1)"
if errorlevel 1 (
  echo Install Node.js 22.19 or newer, then run this file again.
  pause
  exit /b 1
)
if not exist "node_modules\vite\package.json" (
  call npm ci
  if errorlevel 1 goto failed
)
if not exist ".env" copy /-Y ".env.example" ".env" >nul
call npm run build
if errorlevel 1 goto failed
echo.
echo Open http://127.0.0.1:3001 in your browser once the server is ready.
echo Keep this window open. Press Ctrl+C to stop.
echo If your .env sets another PORT, use the URL printed by the server.
call npm start
if errorlevel 1 goto failed
exit /b 0
:failed
echo.
echo Startup failed. Read the message above. Your .env and data were preserved.
pause
exit /b 1
