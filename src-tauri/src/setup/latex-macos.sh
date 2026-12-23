# Installs BasicTeX and the packages the resume template uses that BasicTeX leaves out.
echo 'Installing BasicTeX (LaTeX). It is about 100 MB. macOS asks for your password to install it.'
set -e
pkg="$(mktemp -d)/BasicTeX.pkg"
curl -fL --progress-bar -o "$pkg" https://mirror.ctan.org/systems/mac/mactex/BasicTeX.pkg
sudo installer -pkg "$pkg" -target /
rm -f "$pkg"
export PATH="/Library/TeX/texbin:$PATH"
sudo tlmgr update --self
sudo tlmgr install preprint titlesec marvosym enumitem fancyhdr fontawesome collection-fontsrecommended
echo
echo 'Done. Go back to Job Desk and click Check again.'
