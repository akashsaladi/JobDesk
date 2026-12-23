# Installs MiKTeX and the packages the resume templates use that its basic set leaves out.
Write-Host 'Installing MiKTeX (LaTeX). It is about 150 MB.'
winget install --id MiKTeX.MiKTeX -e --accept-package-agreements
$miktex = "$env:LOCALAPPDATA\Programs\MiKTeX", "$env:ProgramFiles\MiKTeX" | ForEach-Object { "$_\miktex\bin\x64\miktex.exe" } | Where-Object { Test-Path $_ } | Select-Object -First 1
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
}
