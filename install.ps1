$ErrorActionPreference = "Stop"
$InstallDir = if ($env:BURNREDACT_HOME) { $env:BURNREDACT_HOME } else { Join-Path $HOME ".burnredact" }
if (Test-Path (Join-Path $InstallDir ".git")) {
  git -C $InstallDir pull --ff-only --quiet
} else {
  if (Test-Path $InstallDir) { Remove-Item -Recurse -Force $InstallDir }
  git clone --depth 1 --quiet https://github.com/cltstl543/burnredact.git $InstallDir
}
Write-Host "BurnRedact installed to $InstallDir"
Write-Host "Try: node `"$InstallDir\bin\burnredact.js`" inspect your-file.pdf"
