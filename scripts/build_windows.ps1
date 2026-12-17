# Build Free lottery as a single-file Windows executable (self-extracting PyInstaller onefile).
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$Python = $env:PYTHON
if (-not $Python) {
  if (Get-Command py -ErrorAction SilentlyContinue) {
    & py -3 -m PyInstaller --noconfirm --clean --onefile --windowed --name "FreeLottery" --add-data "public;public" launcher.py
  } else {
    & python -m PyInstaller --noconfirm --clean --onefile --windowed --name "FreeLottery" --add-data "public;public" launcher.py
  }
} else {
  & $Python -m PyInstaller --noconfirm --clean --onefile --windowed --name "FreeLottery" --add-data "public;public" launcher.py
}
if ($LASTEXITCODE -ne 0) { throw "PyInstaller build failed with exit code $LASTEXITCODE" }
$out = Join-Path $Root "dist\FreeLottery.exe"
if (-not (Test-Path -LiteralPath $out)) { throw "Build output missing: $out" }
Write-Host "Built: $out"
