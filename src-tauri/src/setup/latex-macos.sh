# Installs BasicTeX and the packages the resume templates use that BasicTeX leaves out.
echo 'Installing BasicTeX (LaTeX). It is about 210 MB with the fonts. macOS asks for your password to install it.'
set -e
pkg="$(mktemp -d)/BasicTeX.pkg"
curl -fL --progress-bar -o "$pkg" https://mirror.ctan.org/systems/mac/mactex/BasicTeX.pkg
sudo installer -pkg "$pkg" -target /
rm -f "$pkg"
export PATH="/Library/TeX/texbin:$PATH"
sudo tlmgr update --self
# A package TeX Live no longer has is named and left out, and the rest still goes in.
sudo tlmgr install preprint titlesec marvosym enumitem fancyhdr fontawesome fontawesome5 collection-fontsrecommended ||
  echo 'Some packages did not go in. The lines above say which.'
echo
echo 'Done. Go back to Job Desk and click Check again.'
