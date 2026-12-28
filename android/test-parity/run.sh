#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
./dependencies.sh
mkdir -p build/test
JAR=build/test/json-20250517.jar
if [[ ! -f $JAR ]]; then
  curl --retry 2 -fsSL https://repo.maven.apache.org/maven2/org/json/json/20250517/json-20250517.jar -o "$JAR"
fi
printf '3ea61b2a06e31edf1c91134fe9106b0ebb16628be169f3db75bc7a2b06b45796  %s\n' "$JAR" | sha256sum -c -
CP="$JAR:$(printf '%s:' build/libs/*.jar)build/test"
java -m jdk.compiler/com.sun.tools.javac.Main -cp "$CP" -d build/test app/Legacy.java app/Relay.java test-parity/HostTest.java
args=()
if [[ -n "${PELICAN_TEST_LAN_IP:-}" ]]; then
  port=$((20000 + RANDOM % 10000))
  node ../server.mjs "$port" >build/test/relay.log &
  server=$!
  trap 'kill "$server" 2>/dev/null || true' EXIT
  for i in {1..50}; do
    if curl -fs "http://127.0.0.1:$port/api/pelican" >/dev/null; then break;fi
    sleep .1
  done
  kill -0 "$server"
  args+=("$PELICAN_TEST_LAN_IP:$port")
fi
java -cp "$CP" io.github.deepshawn.pelican.HostTest "${args[@]}"
