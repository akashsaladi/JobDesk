# Is this Windows setup file ours to look at? Its icon has to be the one of the app it
# installs, and its details have to name the maker.
#   check-setup-file.ps1 <setup file> <installed job-desk.exe>
param([string]$Setup, [string]$App)
$maker = (Get-Item $Setup).VersionInfo.CompanyName
if ($maker -ne "Akash Saladi") { "The setup file names '$maker' as its maker."; exit 1 }
Add-Type -AssemblyName System.Drawing
$a = [Drawing.Icon]::ExtractAssociatedIcon($Setup).ToBitmap()
$b = [Drawing.Icon]::ExtractAssociatedIcon($App).ToBitmap()
$off = 0
for ($x = 0; $x -lt 32; $x++) { for ($y = 0; $y -lt 32; $y++) { $off += [math]::Abs($a.GetPixel($x, $y).G - $b.GetPixel($x, $y).G) } }
$off = $off / 1024
if ($off -gt 12) { "The setup file doesn't have the app's icon (they differ by $([int]$off) of 255)."; exit 1 }
"The setup file has the app's icon and its maker's name."
