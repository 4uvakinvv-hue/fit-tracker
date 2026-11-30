#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
: "${ANDROID_JAR:?Set ANDROID_JAR to an Android API 35 android.jar}"
: "${ANDROID_BUILD_TOOLS:?Set ANDROID_BUILD_TOOLS to Android SDK Build Tools 35}"
: "${RECOMPOT_KEYSTORE:?Set RECOMPOT_KEYSTORE to the signing keystore}"
: "${RECOMPOT_OUT:?Set RECOMPOT_OUT to the APK output path}"
: "${RECOMPOT_KEY_PASSWORD:?Set RECOMPOT_KEY_PASSWORD to the signing password}"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/gen" "$work/classes" "$work/dex"
sdk="$ANDROID_BUILD_TOOLS"
"$sdk/aapt2" compile --dir native/res -o "$work/res.zip"
"$sdk/aapt2" link -I "$ANDROID_JAR" --manifest native/AndroidManifest.xml \
  --custom-package ru.forma.recompot -A web --java "$work/gen" -o "$work/unsigned.apk" "$work/res.zip"
mapfile -d '' sources < <(find native/src "$work/gen" -name '*.java' -print0)
if [[ -n "${RECOMPOT_ECJ:-}" ]]; then
  java -jar "$RECOMPOT_ECJ" -nowarn -proc:none -source 8 -target 8 -bootclasspath "$ANDROID_JAR:$(dirname "$ANDROID_JAR")/core-for-system-modules.jar" \
    -d "$work/classes" "${sources[@]}"
else
  javac -source 8 -target 8 -bootclasspath "$ANDROID_JAR:$(dirname "$ANDROID_JAR")/core-for-system-modules.jar" -d "$work/classes" "${sources[@]}"
fi
(cd "$work/classes"; zip -q -X -r "$work/classes.jar" .)
"$sdk/d8" --lib "$ANDROID_JAR" --min-api 31 --output "$work/dex" "$work/classes.jar"
(cd "$work/dex"; zip -q -X "$work/unsigned.apk" classes.dex)
"$sdk/zipalign" -f 4 "$work/unsigned.apk" "$work/aligned.apk"
"$sdk/apksigner" sign --ks "$RECOMPOT_KEYSTORE" --ks-pass env:RECOMPOT_KEY_PASSWORD \
  --key-pass env:RECOMPOT_KEY_PASSWORD --out "$RECOMPOT_OUT" "$work/aligned.apk"
"$sdk/apksigner" verify "$RECOMPOT_OUT"
