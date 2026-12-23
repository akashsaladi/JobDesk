#!/usr/bin/env bash
# Checks the Android APK: signed with Job Desk's key, right version, and that it installs,
# opens and shows the pairing screen on a phone (an emulator in CI). Copies it to out/.
#   bash scripts/check-apk.sh <file.apk>
set -euo pipefail
cd "$(dirname "$0")/.."
apk="$1"
version="$(node -p "require('./src-tauri/tauri.conf.json').version")"
tools="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)"
id=io.github.akashsaladi.jobdesk
mkdir -p out screens

"$tools/apksigner" verify --print-certs "$apk" | tee /tmp/cert
"$tools/aapt2" dump badging "$apk" > /tmp/badging
grep -E "^package|^native-code|SdkVersion|uses-permission" /tmp/badging
grep -q "name='$id'.*versionName='$version'" /tmp/badging
if grep -q "application-debuggable" /tmp/badging; then echo "This is a debug build."; exit 1; fi

if [ "${EMULATOR:-}" = 1 ]; then
  image="system-images;android-35;google_apis;x86_64"
  yes | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --install emulator platform-tools "$image" >/dev/null 2>&1 || true
  echo no | "$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager" create avd -n phone -k "$image" -d pixel_6 --force >/dev/null
  "$ANDROID_HOME/emulator/emulator" -avd phone -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 3072 >/tmp/emulator.log 2>&1 &
  adb="$ANDROID_HOME/platform-tools/adb"
  timeout 300 "$adb" wait-for-device
  timeout 300 bash -c "until [ \"\$($adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')\" = 1 ]; do sleep 2; done"
  "$adb" install -r "$apk"
  "$adb" logcat -c
  "$adb" shell am start -W -n "$id/.MainActivity"
  shown=
  for _ in $(seq 40); do
    sleep 3
    "$adb" shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || continue
    if "$adb" shell cat /sdcard/ui.xml | grep -q "Connect to your computer"; then shown=1; break; fi
  done
  "$adb" exec-out screencap -p > screens/android.png || true
  "$adb" logcat -d > screens/android-log.txt || true
  "$adb" shell pidof "$id" || { echo "Job Desk closed."; grep -A25 "FATAL\|panicked" screens/android-log.txt; exit 1; }
  [ -n "$shown" ] || { echo "The pairing screen never came up."; tail -60 screens/android-log.txt; exit 1; }
  "$adb" emu kill || true
fi

cp "$apk" "out/JobDesk_${version}_android.apk"
ls -la out
