#!/usr/bin/env bash
# Run on the host JVM. The platform supplies org.json on the device.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p build/test
JAR=build/test/json-20250517.jar
if [[ ! -f $JAR ]]; then
  curl -fsSL https://repo.maven.apache.org/maven2/org/json/json/20250517/json-20250517.jar -o "$JAR"
fi
printf '3ea61b2a06e31edf1c91134fe9106b0ebb16628be169f3db75bc7a2b06b45796  %s\n' "$JAR" | sha256sum -c -
java -m jdk.compiler/com.sun.tools.javac.Main -cp "$JAR" -d build/test src/{Ride,Course}.java test/Smoke.java
java -cp "build/test:$JAR" io.github.deepshawn.pelican.Smoke
