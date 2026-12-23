# Installs Claude Code. Its installer runs in a PowerShell of its own, because it ends the
# one it runs in when something goes wrong, and this window would close before it is read.
Write-Host 'Installing Claude Code. It takes about a minute.'
$ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$claude = "$env:USERPROFILE\.local\bin\claude.exe"
& $ps -NoProfile -ExecutionPolicy Bypass -Command '[Net.ServicePointManager]::SecurityProtocol = 3072; irm https://claude.ai/install.ps1 | iex'
if (-not (Test-Path $claude) -and (Get-Command winget -ErrorAction SilentlyContinue)) {
  Write-Host ''
  Write-Host 'That did not work. Trying the Windows package manager...'
  winget install --id Anthropic.ClaudeCode -e --source winget --accept-source-agreements --accept-package-agreements --disable-interactivity
}
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + $env:Path
Write-Host ''
if ((Test-Path $claude) -or (Get-Command claude -ErrorAction SilentlyContinue)) {
  Write-Host 'Done. Go back to Job Desk and click Sign in.'
} else {
  Write-Host 'Claude Code is not installed yet. The lines above say why.'
  Write-Host 'Check your internet connection and try again, or see https://claude.ai/code'
}
