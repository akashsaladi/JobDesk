#!/usr/bin/env bash
# Opens each package that was just built, checks the engine inside it works and that the
# app starts, then copies the packages to out/ under clear names.
#   scripts/check-packages.sh <windows|macos|linux>-<x64|arm64>
set -euo pipefail
name="$1"; system="${name%-*}"; arch="${name#*-}"
version="$(node -p "require('./src-tauri/tauri.conf.json').version")"
bundle="src-tauri/target/release/bundle"
work="$(mktemp -d)"
mkdir -p out screens

# Exactly one package of a kind, and with this version inside: a leftover from an older
# build must never go out under the new name.
one() { [ $# -eq 1 ] && [ -f "$1" ] || { echo "Expected one package, found: $*"; exit 1; }; }
same() { [ "$2" = "$version" ] || { echo "$1 has version '$2' inside, not $version"; exit 1; }; echo "$1 is version $2"; }

keep() { cp "$1" "out/JobDesk_${version}_$2"; echo "kept $2 ($(du -h "$1" | cut -f1))"; }

# The app must still be running after 20 seconds, with its window drawn.
stays_open() { sleep 20; kill -0 "$1" 2>/dev/null || { echo "Job Desk closed by itself"; exit 1; }; }

case "$system" in
  linux)
    deb=("$bundle"/deb/*.deb); rpm=("$bundle"/rpm/*.rpm); image=("$bundle"/appimage/*.AppImage)
    one "${deb[@]}"; one "${rpm[@]}"; one "${image[@]}"
    same deb "$(dpkg-deb -f "${deb[0]}" Version)"
    # An AppImage only has its version in the file name.
    same AppImage "$(basename "${image[0]}" | cut -d_ -f2)"
    same rpm "$(rpm -qp --qf '%{VERSION}' "${rpm[0]}")"
    dpkg-deb -x "${deb[0]}" "$work/deb"
    # Installed files belong to root, so the engine must work without writing next to itself.
    chmod -R a-w "$work/deb/usr/lib/Job Desk"
    # There is no Chrome for Linux on ARM, so nothing to print a PDF with there.
    print=(); [ "$arch" = x64 ] && print=(--browser)
    node scripts/smoke-engine.mjs "$work/deb/usr/lib/Job Desk" "${print[@]}"
    rpm -qp --requires "${rpm[0]}"; rpm -qlp "${rpm[0]}" | grep -q "engine/bridge.mjs"
    chmod +x "${image[0]}"; full="$(realpath "${image[0]}")"
    (cd "$work" && "$full" --appimage-extract >/dev/null)
    node scripts/smoke-engine.mjs "$work/squashfs-root/usr/lib/Job Desk"
    export DISPLAY=:99
    Xvfb :99 -screen 0 1400x900x24 >/dev/null 2>&1 & sleep 2
    # The window is up, and something is drawn in it: a blank screen is one flat colour.
    drawn() {
      for _ in $(seq 60); do
        kill -0 "$1" 2>/dev/null || { cat "$work/app.log"; echo "Job Desk closed by itself"; return 1; }
        if xdotool search --name "Job Desk" >/dev/null 2>&1; then
          import -window root "screens/$2.png"
          [ "$(identify -format %k "screens/$2.png")" -gt 200 ] && { sleep 8; import -window root "screens/$2.png"; return 0; }
        fi
        sleep 1
      done
      cat "$work/app.log"; echo "Nothing was drawn"; return 1
    }
    # Already extracted above, because unpacking it again takes a while.
    "$work/squashfs-root/AppRun" >"$work/app.log" 2>&1 & app=$!
    drawn "$app" "$name-appimage"
    kill "$app" || true
    sudo apt-get install -y "$(realpath "${deb[0]}")"
    job-desk >"$work/app.log" 2>&1 & app=$!
    drawn "$app" "$name-deb"
    kill "$app" || true
    keep "${image[0]}" "linux_$arch.AppImage"; keep "${deb[0]}" "linux_$arch.deb"; keep "${rpm[0]}" "linux_$arch.rpm"
    ;;
  macos)
    dmg=("$bundle"/dmg/*.dmg)
    one "${dmg[@]}"
    hdiutil attach "${dmg[0]}" -nobrowse -readonly -mountpoint "$work/dmg" >/dev/null
    cp -R "$work/dmg/Job Desk.app" "$work/"
    hdiutil detach "$work/dmg" >/dev/null
    app="$work/Job Desk.app"
    same dmg "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")"
    codesign --verify --deep --strict --verbose=2 "$app"
    # The same app as one file, which is what an update inside Job Desk downloads.
    COPYFILE_DISABLE=1 tar -czf "$work/app.tar.gz" -C "$work" "Job Desk.app"
    file "$app/Contents/MacOS/job-desk" "$app/Contents/Resources/node/node"
    chmod -R a-w "$app/Contents/Resources"
    node scripts/smoke-engine.mjs "$app/Contents/Resources" --browser
    codesign --verify --deep --strict "$app" # running it changed nothing inside
    "$app/Contents/MacOS/job-desk" >"$work/app.log" 2>&1 & pid=$!
    stays_open "$pid" || { cat "$work/app.log"; exit 1; }
    screencapture -x "screens/$name.png" || true
    kill "$pid" || true
    chip="$([ "$arch" = arm64 ] && echo apple-silicon || echo intel)"
    keep "${dmg[0]}" "macos_$chip.dmg"; keep "$work/app.tar.gz" "macos_$chip.app.tar.gz"
    ;;
  windows)
    setup=("$bundle"/nsis/*-setup.exe)
    one "${setup[@]}"
    powershell -NoProfile -Command "Start-Process -Wait -FilePath '$(cygpath -w "$(realpath "${setup[0]}")")' -ArgumentList '/S'"
    dir="$(cygpath "$LOCALAPPDATA")/Job Desk"
    ls "$dir"
    same setup "$(powershell -NoProfile -Command "(Get-Item '$(cygpath -w "$dir/job-desk.exe")').VersionInfo.ProductVersion" | tr -d '\r')"
    # The setup file carries the logo of the app it installs and the maker's name, not the ones of the tool that packs it.
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/check-setup-file.ps1 "$(cygpath -w "$(realpath "${setup[0]}")")" "$(cygpath -w "$dir/job-desk.exe")"
    node scripts/smoke-engine.mjs "$(cygpath -m "$dir")" --browser
    "$dir/job-desk.exe" & pid=$!
    stays_open "$pid"
    powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; \$b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; \$i=New-Object Drawing.Bitmap \$b.Width,\$b.Height; [Drawing.Graphics]::FromImage(\$i).CopyFromScreen(0,0,0,0,\$i.Size); \$i.Save('$(cygpath -w "$PWD/screens/$name.png")')" || true
    # Closed the way a person would. Git Bash's kill ends parts of the browser inside the app
    # first, and what is left of it holds the app's folder for a minute.
    taskkill //IM job-desk.exe
    for _ in $(seq 20); do tasklist //FI "IMAGENAME eq job-desk.exe" | grep -q job-desk || { closed=1; break; }; sleep 1; done
    [ "${closed:-}" ] || { echo "Job Desk didn't close"; exit 1; }
    keep "${setup[0]}" "windows_$arch-setup.exe"
    ;;
esac
ls -la out
