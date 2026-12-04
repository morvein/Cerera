#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
case "$(uname -m)" in
  x86_64) folder=linux-unpacked ;;
  aarch64|arm64) folder=linux-arm64-unpacked ;;
  *) printf '%s\n' 'Cerera requires x64 or ARM64 Linux.' >&2; exit 1 ;;
esac
app="$root/Cerera/release/$folder/cerera"
if [ ! -x "$app" ]; then
  printf '%s\n' 'Build Cerera first: cd Cerera && npm ci && npm run package:linux' >&2
  exit 1
fi
exec "$app" "$@"
