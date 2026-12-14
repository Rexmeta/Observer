@echo off
cd /d "%~dp0"
py -3.12 windows_start.py %*
if errorlevel 1 (
  echo.
  echo Observer could not start. See the message above and README.md.
  pause
  exit /b 1
)
