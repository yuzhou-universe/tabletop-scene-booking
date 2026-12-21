@echo off
setlocal
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" -m uvicorn backend.main:app --reload %*
) else (
  python -m uvicorn backend.main:app --reload %*
)
exit /b %ERRORLEVEL%
