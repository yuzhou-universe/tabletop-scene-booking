$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot
$venvPython = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
if (Test-Path -LiteralPath $venvPython) {
    & $venvPython -m uvicorn backend.main:app --reload @args
} else {
    & python -m uvicorn backend.main:app --reload @args
}
exit $LASTEXITCODE
