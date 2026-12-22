# Job Desk setup (based on career-ops) for a new Windows laptop.
#
# Open PowerShell (Start menu -> type PowerShell -> Enter) and paste:
#
#   irm https://raw.githubusercontent.com/akashsaladi/career-ops/main/desktop/setup.ps1 | iex
#
# It checks Node.js and Git (offering to install them with winget), downloads
# career-ops to your user folder, installs its packages, makes your own profile
# folder, offers Claude Code, and installs the Job Desk app. Running it again is
# safe: it updates what is there and skips what is done.
#
# Optional settings (set before running):
#   $env:JOBDESK_DIR      another folder instead of ~\career-ops
#   $env:JOBDESK_NAME     your folder name, so it isn't asked
#   $env:JOBDESK_ASSUME   'yes' or 'no' answers every yes/no question
#   $env:JOBDESK_SKIP_APP '1' skips installing the app

$ErrorActionPreference = 'Stop'
$Repo = 'https://github.com/akashsaladi/career-ops.git'
$ReleasesApi = 'https://api.github.com/repos/akashsaladi/career-ops/releases/latest'
$Dir = if ($env:JOBDESK_DIR) { $env:JOBDESK_DIR } else { Join-Path $HOME 'career-ops' }
$MinNode = 22
# npm.cmd / npx.cmd, not npm / npx: Windows PowerShell's default policy blocks the
# npm.ps1 shims that the bare names resolve to.

function Step($text) { Write-Host ''; Write-Host "==> $text" -ForegroundColor Cyan }
function Info($text) { Write-Host "    $text" }
function Have($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Ask-YesNo($question) {
  if ($env:JOBDESK_ASSUME) { Info "$question -> $($env:JOBDESK_ASSUME)"; return ($env:JOBDESK_ASSUME -match '^(y|yes)$') }
  $answer = Read-Host "$question [Y/n]"
  return ($answer -eq '' -or $answer -match '^(y|yes)$')
}
# Native commands don't throw on failure; this does.
function Run($exe) {
  & $exe @args
  if ($LASTEXITCODE -ne 0) { throw "'$exe $args' failed (exit code $LASTEXITCODE)." }
}
function Install-WithWinget($id, $name, $site) {
  if (-not (Have 'winget')) { throw "$name is missing. Install it from $site, then run this setup again." }
  if (-not (Ask-YesNo "$name is not installed. Install it now with winget?")) { throw "$name is needed. Install it from $site, then run this setup again." }
  # winget shows its own license prompts for you to accept.
  & winget install -e --id $id
  if ($LASTEXITCODE -ne 0) { throw "Installing $name failed. Install it from $site, then run this setup again." }
  Refresh-Path
}

Write-Host 'Job Desk setup (based on career-ops)' -ForegroundColor Green
Info "Folder: $Dir"

# 1. Tools -------------------------------------------------------------------
Step 'Checking Node.js'
if (-not (Have 'node')) { Install-WithWinget 'OpenJS.NodeJS.LTS' 'Node.js' 'https://nodejs.org' }
$nodeVersion = (& node -v).Trim()
$nodeMajor = [int]($nodeVersion.TrimStart('v').Split('.')[0])
if ($nodeMajor -lt $MinNode) {
  Info "Node.js $nodeVersion is too old (need $MinNode or newer)."
  Install-WithWinget 'OpenJS.NodeJS.LTS' 'A newer Node.js' 'https://nodejs.org'
  $nodeVersion = (& node -v).Trim()
}
Info "Node.js $nodeVersion"

Step 'Checking Git'
if (-not (Have 'git')) { Install-WithWinget 'Git.Git' 'Git' 'https://git-scm.com' }
Info ((& git --version).Trim())

# 2. Code --------------------------------------------------------------------
Step 'Getting career-ops'
if (Test-Path (Join-Path $Dir '.git')) {
  Info 'Already downloaded, updating.'
  Run git -C $Dir pull --ff-only
} elseif (Test-Path $Dir) {
  throw "$Dir already exists and is not a career-ops download. Move it away or set `$env:JOBDESK_DIR to another folder."
} else {
  Run git clone $Repo $Dir
}
Set-Location $Dir

Step 'Installing packages (a few minutes the first time)'
Run npm.cmd install --no-audit --no-fund
Run npm.cmd --prefix web ci --no-audit --no-fund
Step 'Installing the browser used to make PDFs'
Run npx.cmd playwright install chromium

# 3. Your profile folder ------------------------------------------------------
Step 'Your profile'
$marker = Join-Path $Dir '.career-ops-data'
$current = if (Test-Path $marker) { (Get-Content $marker -Raw).Trim() } else { '' }
$keep = $false
if ($current) { $keep = Ask-YesNo "This laptop already uses '$current'. Keep it?" }
if (-not $keep) {
  $name = if ($env:JOBDESK_NAME) { $env:JOBDESK_NAME.Trim().ToLower() } else { '' }
  while ($name -notmatch '^[a-z0-9][a-z0-9_-]{0,63}$') {
    $name = (Read-Host 'Your first name, for your folder (letters and numbers, e.g. priya)').Trim().ToLower()
  }
  $person = Join-Path (Join-Path $Dir 'people') $name
  New-Item -ItemType Directory -Force $person | Out-Null
  # No BOM, so the CLI and the web read the same path.
  [IO.File]::WriteAllText($marker, "people/$name`n")
  Info "Your files live in $person"
}
# Creates the personal settings files in your folder from templates; never overwrites.
# The CV and profile come next, from Job Desk's first screen or from Claude.
Run node doctor.mjs --json --init-templates | Out-Null
Info 'Your folder is ready.'

# 4. Claude Code ----------------------------------------------------------------
Step 'Claude Code (the AI that evaluates jobs and tailors your CV)'
if (Have 'claude') {
  Info 'Already installed.'
} elseif (Ask-YesNo 'Install Claude Code now? You need your own Claude subscription to use it.') {
  Run npm.cmd install -g '@anthropic-ai/claude-code'
  Refresh-Path
  Info 'Installed. Sign in once by typing  claude  in PowerShell.'
} else {
  Info 'Skipped. Job Desk still opens; evaluations need Claude Code later.'
}

# 5. The app --------------------------------------------------------------------
Step 'Installing the Job Desk app'
if ($env:JOBDESK_SKIP_APP -eq '1') { Info 'Skipped (JOBDESK_SKIP_APP).' } else {
$appConfigDir = Join-Path $env:APPDATA 'Job Desk'
New-Item -ItemType Directory -Force $appConfigDir | Out-Null
[IO.File]::WriteAllText((Join-Path $appConfigDir 'config.json'), (@{ checkout = $Dir } | ConvertTo-Json))
try {
  $release = Invoke-RestMethod $ReleasesApi -Headers @{ 'User-Agent' = 'jobdesk-setup' }
  $asset = $release.assets | Where-Object { $_.name -like '*.exe' } | Select-Object -First 1
  if (-not $asset) { throw 'no installer in the latest release' }
  $installer = Join-Path $env:TEMP $asset.name
  Info "Downloading $($asset.name)"
  Invoke-WebRequest $asset.browser_download_url -OutFile $installer -UseBasicParsing
  Info 'If Windows SmartScreen warns, choose More info -> Run anyway.'
  Start-Process $installer -Wait
} catch {
  Info "Could not get the installer ($($_.Exception.Message))."
  Info "Get it from https://github.com/akashsaladi/career-ops/releases, or build it: cd desktop; npm install; npm run dist"
}
}

Write-Host ''
Write-Host 'Done.' -ForegroundColor Green
Info 'Open Job Desk from the desktop or Start menu. The first start takes a few minutes.'
Info 'Its first screen asks for your CV: paste it, or drop the PDF (pick Claude Code under Config first).'
Info "Or open PowerShell in $Dir, type  claude  and say: set up my profile."

