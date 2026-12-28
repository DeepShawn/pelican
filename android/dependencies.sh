#!/usr/bin/env bash
# Pinned build inputs for the Android LAN client. No downloads at game launch.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p build/libs
download_jar() {
  local path="$1" digest="$2" dest="build/libs/${1##*/}"
  if [[ ! -f "$dest" ]] || ! printf '%s  %s\n' "$digest" "$dest" | sha256sum -c --status; then
    curl --retry 2 -fsSL "https://repo.maven.apache.org/maven2/$path" -o "$dest"
  fi
  printf '%s  %s\n' "$digest" "$dest" | sha256sum -c -
}
download_jar org/java-websocket/Java-WebSocket/1.6.0/Java-WebSocket-1.6.0.jar eae29213e4f16515639c28957200f011b3967fffcada1962cf0255d24919c22f
download_jar org/slf4j/slf4j-api/2.0.16/slf4j-api-2.0.16.jar a12578dde1ba00bd9b816d388a0b879928d00bab3c83c240f7013bf4196c579a
download_jar org/slf4j/slf4j-nop/2.0.16/slf4j-nop-2.0.16.jar deca6c04ed35515a0a911fa44c0e836bee92c0c59d2e8fa9bab8ffbc464a9ba7
