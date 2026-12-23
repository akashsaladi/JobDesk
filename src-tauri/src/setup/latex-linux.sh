# Installs TeX Live with the packages the resume template uses.
echo 'Installing TeX Live (LaTeX). Your system asks for your password to install it.'
if command -v apt-get >/dev/null; then
  sudo apt-get update && sudo apt-get install -y texlive-latex-recommended texlive-latex-extra texlive-fonts-recommended texlive-fonts-extra lmodern
elif command -v dnf >/dev/null; then
  sudo dnf install -y texlive-scheme-basic 'tex(fullpage.sty)' 'tex(titlesec.sty)' 'tex(marvosym.sty)' 'tex(enumitem.sty)' 'tex(fancyhdr.sty)' 'tex(fontawesome.sty)' 'tex(lmodern.sty)' 'tex(tabularx.sty)' 'tex(multicol.sty)'
elif command -v pacman >/dev/null; then
  sudo pacman -S --needed texlive-latexextra texlive-fontsrecommended texlive-fontsextra
elif command -v zypper >/dev/null; then
  sudo zypper install -y texlive-scheme-medium texlive-preprint texlive-fontawesome texlive-marvosym
else
  echo 'Install TeX Live with your package manager, or from https://tug.org/texlive'
fi && { echo; echo 'Done. Go back to Job Desk and click Check again.'; }
