# Installs TeX Live with the packages the resume templates use. A package that this
# system does not have is left out, and the rest still goes in.
echo 'Installing TeX Live (LaTeX). Your system asks for your password to install it.'

# The names this system knows. apt and pacman stop at the first one they don't.
known() {
  look=$1; shift
  for p in "$@"; do
    if $look "$p" >/dev/null 2>&1; then echo "$p"; else echo "Left out, not available here: $p" >&2; fi
  done
}
big() { echo 'It is 800 to 900 MB: the icon fonts come in one package with many others.'; }

if command -v apt-get >/dev/null; then
  big
  # "Recommends" would add Java and 200 MB more. The ones worth having are named here.
  sudo apt-get update && sudo apt-get install -y --no-install-recommends $(known 'apt-cache show' texlive-latex-recommended texlive-latex-extra texlive-plain-generic texlive-fonts-recommended texlive-fonts-extra lmodern cm-super tex-gyre)
elif command -v dnf >/dev/null; then
  sudo dnf install -y --setopt=strict=0 texlive-scheme-basic 'tex(geometry.sty)' 'tex(hyperref.sty)' 'tex(fullpage.sty)' 'tex(titlesec.sty)' 'tex(marvosym.sty)' 'tex(enumitem.sty)' 'tex(fancyhdr.sty)' 'tex(fontawesome.sty)' 'tex(fontawesome5.sty)' 'tex(lmodern.sty)' 'tex(tabularx.sty)' 'tex(multicol.sty)'
elif command -v pacman >/dev/null; then
  big
  sudo pacman -S --needed $(known 'pacman -Si' texlive-latexextra texlive-fontsrecommended texlive-fontsextra)
elif command -v zypper >/dev/null; then
  sudo zypper --ignore-unknown install -y --no-recommends texlive-scheme-basic texlive-collection-latexrecommended texlive-collection-fontsrecommended texlive-preprint texlive-titlesec texlive-enumitem texlive-marvosym texlive-fontawesome texlive-fontawesome5
else
  echo 'Install TeX Live with your package manager, or from https://tug.org/texlive'
fi

echo
if command -v pdflatex >/dev/null; then
  echo 'Done. Go back to Job Desk and click Check again.'
else
  echo 'LaTeX is not installed yet. The lines above say why.'
  exit 1
fi
