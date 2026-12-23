# Installs MiKTeX and the packages the resume templates use that its basic set leaves out.
Write-Host 'Installing MiKTeX (LaTeX). It is about 150 MB. If Windows asks for permission, choose Yes.'
function Find-Miktex {
  "$env:LOCALAPPDATA\Programs\MiKTeX", "$env:ProgramFiles\MiKTeX" | ForEach-Object { "$_\miktex\bin\x64\miktex.exe" } | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not (Find-Miktex) -and (Get-Command winget -ErrorAction SilentlyContinue)) {
  # The two "accept" options answer what a new computer asks the first time.
  winget install --id MiKTeX.MiKTeX -e --source winget --accept-source-agreements --accept-package-agreements --disable-interactivity
}
if (-not (Find-Miktex)) {
  Write-Host ''
  Write-Host 'Getting MiKTeX from its own site...'
  try {
    [Net.ServicePointManager]::SecurityProtocol = 3072
    $ProgressPreference = 'SilentlyContinue'
    $dir = Join-Path $env:TEMP 'jobdesk-miktex'
    New-Item -ItemType Directory -Force $dir | Out-Null
    Invoke-WebRequest -UseBasicParsing 'https://miktex.org/download/win/miktexsetup-x64.zip' -OutFile "$dir\setup.zip"
    Expand-Archive -Force "$dir\setup.zip" $dir
    $setup = (Get-ChildItem $dir -Filter 'miktexsetup*.exe' | Select-Object -First 1).FullName
    & $setup --verbose --package-set=basic "--local-package-repository=$dir\packages" download
    & $setup --quiet --package-set=basic "--local-package-repository=$dir\packages" --shared=no install
  } catch { Write-Host $_.Exception.Message }
}
$miktex = Find-Miktex
Write-Host ''
if ($miktex) {
  Write-Host 'Getting the packages for the resume templates...'
  # Fetched here so the first resume does not wait for them. If one fails, MiKTeX gets it
  # when a resume needs it: the engine runs pdfLaTeX with --enable-installer.
  & $miktex packages require geometry titlesec enumitem fontawesome5 fontawesome preprint marvosym fancyhdr kvsetkeys kvdefinekeys pdfescape ltxcmds infwarerr hycolor refcount gettitlestring kvoptions stringenc intcalc bitset bigintcalc rerunfilecheck uniquecounter
  Write-Host ''
  Write-Host 'Done. Go back to Job Desk and click Check again.'
} else {
  Write-Host 'MiKTeX is not installed yet. The lines above say why.'
  Write-Host 'You can also install it yourself from https://miktex.org/download'
}
