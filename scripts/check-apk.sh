#!/usr/bin/env bash
# Checks the Android APK: signed, the right app and version, not a debug build. Copies it
# to out/. scripts/check-phone.mjs then uses it on a phone.
#   bash scripts/check-apk.sh <file.apk>
set -euo pipefail
cd "$(dirname "$0")/.."
apk="$1"
version="$(node -p "require('./src-tauri/tauri.conf.json').version")"
tools="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)"
id=io.github.akashsaladi.jobdesk
mkdir -p out

"$tools/apksigner" verify --print-certs "$apk" | tee /tmp/cert
"$tools/aapt2" dump badging "$apk" > /tmp/badging
grep -E "^package|^native-code|SdkVersion|uses-permission" /tmp/badging
grep -q "name='$id'.*versionName='$version'" /tmp/badging
if grep -q "application-debuggable" /tmp/badging; then echo "This is a debug build."; exit 1; fi

cp "$apk" "out/JobDesk_${version}_android.apk"
ls -la out
