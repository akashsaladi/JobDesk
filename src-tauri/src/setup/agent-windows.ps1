# Installs an AI assistant with its maker's own installer. That runs in a PowerShell of its
# own, because it can end the one it runs in, and this window would close before it is read.
Write-Host 'Installing {NAME}. It takes a minute or two.'
$ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$exe = "$env:LOCALAPPDATA\{EXE}"
$env:CODEX_NON_INTERACTIVE = 'true'
& $ps -NoProfile -ExecutionPolicy Bypass -Command '[Net.ServicePointManager]::SecurityProtocol = 3072; irm {URL} | iex'
Write-Host ''
if (Test-Path $exe) {
  Write-Host 'Done. Go back to Job Desk and click Sign in.'
} else {
  Write-Host '{NAME} is not installed yet. The lines above say why.'
  Write-Host 'Check your internet connection and try again.'
}
