#!/usr/bin/env bash
# Build the shared engine and Android host with Google's build-tools, a JDK and the offline asset compiler.
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:?Set ANDROID_HOME}}"
BT="$SDK/build-tools/${BUILD_TOOLS_VERSION:-35.0.0}"
API="$SDK/platforms/android-35/android.jar"
OUT="$PWD/build"
./dependencies.sh
if [[ "${1:-}" != "--reuse-assets" || ! -f "$OUT/assets/bird.bin" ]]; then
  rm -rf "$OUT/assets"
  node export.mjs
fi
mkdir -p "$OUT/assets/licenses"
cp shaders/* "$OUT/assets/"
(cd ..; node build.mjs --android)
cp node_modules/core-js/LICENSE "$OUT/assets/licenses/core-js.txt"
cp licenses/*.txt ../licenses/OFL.txt "$OUT/assets/licenses/"
for lib in three peerjs peerjs-js-binarypack eventemitter3 sdp webrtc-adapter @msgpack/msgpack; do
  cp ../node_modules/"$lib"/LICENSE* "$OUT/assets/licenses/${lib##*/}.txt"
done
rm -rf "$OUT/classes" "$OUT/dex"
mkdir -p "$OUT/classes" "$OUT/dex"
"$BT/aapt2" compile --dir res -o "$OUT/res.zip"
"$BT/aapt2" link -I "$API" -o "$OUT/base.apk" --manifest AndroidManifest.xml -A "$OUT/assets" "$OUT/res.zip"
CLASSPATH=$(printf '%s:' "$OUT"/libs/*.jar)
java -m jdk.compiler/com.sun.tools.javac.Main -encoding UTF-8 -source 8 -target 8 -Xlint:-options -bootclasspath "$API:$BT/core-lambda-stubs.jar" -classpath "$CLASSPATH" -d "$OUT/classes" app/*.java src/*.java
mapfile -d "" classes < <(find "$OUT/classes" -name "*.class" -print0 | sort -z)
"$BT/d8" --release --lib "$API" --min-api 26 --output "$OUT/dex" "${classes[@]}" "$OUT"/libs/*.jar
(cd "$OUT/dex"; zip -q "$OUT/base.apk" classes*.dex)
"$BT/zipalign" -f 4 "$OUT/base.apk" "$OUT/aligned.apk"
: "${PELICAN_KEYSTORE:?Specify a private keystore outside the repo}"
: "${PELICAN_PASSWORD_FILE:?Specify a private password file}"
APK="$OUT/Tour-de-Pelican-2.0.0.apk"
"$BT/apksigner" sign --ks "$PELICAN_KEYSTORE" --ks-key-alias "${PELICAN_ALIAS:-pelican}" \
  --ks-pass "file:$PELICAN_PASSWORD_FILE" --v4-signing-enabled false --out "$APK" "$OUT/aligned.apk"
"$BT/apksigner" verify --verbose --print-certs "$APK"
"$BT/zipalign" -c 4 "$APK"
(cd "$OUT"; sha256sum "${APK##*/}" >SHA256SUMS.txt && cat SHA256SUMS.txt)
