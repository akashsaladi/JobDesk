#!/usr/bin/env bash
# Starts an Android phone without a window on a Linux CI machine and waits until it is ready.
set -euo pipefail
image="system-images;android-35;google_apis;x86_64"
sudo chmod 666 /dev/kvm
sdk="$ANDROID_HOME/cmdline-tools/latest/bin"
# Both tools have to look for the phone in the same place.
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"
(yes || true) | "$sdk/sdkmanager" --install emulator platform-tools "$image" >/dev/null
echo no | "$sdk/avdmanager" create avd -n phone -k "$image" -d pixel_6 --force >/dev/null
# The camera looks into a virtual room with this picture right in front of it. The test
# puts the pairing code there.
cp src-tauri/icons/icon.png /tmp/camera.png
room="$ANDROID_HOME/emulator/resources"
ln -sf /tmp/camera.png "$room/code.png"
printf 'poster wall\nsize 0.6 0.6\nposition 0 0 -1.2\nrotation 0 0 0\ndefault code.png\n' > "$room/Toren1BD.posters"
nohup "$ANDROID_HOME/emulator/emulator" -avd phone -no-window -no-audio -no-boot-anim -no-snapshot \
  -gpu swiftshader_indirect -camera-back environment -memory 3072 >/tmp/emulator.log 2>&1 &
adb="$ANDROID_HOME/platform-tools/adb"
timeout 300 "$adb" wait-for-device || { tail -30 /tmp/emulator.log; exit 1; }
timeout 300 bash -c "until [ \"\$($adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')\" = 1 ]; do sleep 2; done"
"$adb" shell settings put global animator_duration_scale 0
"$adb" shell settings put secure show_ime_with_hard_keyboard 0
"$adb" shell wm dismiss-keyguard
echo "The phone is ready."
