#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
case "$(uname -m)" in
  arm64) folder=mac-arm64 ;;
  x86_64) folder=mac ;;
  *) printf '%s\n' 'Cerera requires an Intel or Apple Silicon Mac.' >&2; exit 1 ;;
esac
app="$root/Cerera/release/$folder/Cerera.app"
if [ ! -d "$app" ]; then
  printf '%s\n' 'Build Cerera first: cd Cerera && npm ci && npm run package:mac' >&2
  exit 1
fi
exec open "$app" --args "$@"
