#!/bin/sh
# Packs a built Tabrega, so that servers need neither the build tools nor the sound download.
set -eu
cd "$(dirname "$0")/.."
name="tabrega-$1"
test -f web/dist/index.html
out=$(mktemp -d)
trap 'rm -r "$out"' EXIT
mkdir -p "$out/$name/shared" "$out/$name/server" "$out/$name/web" "$out/$name/scripts"
cp package.json package-lock.json LICENSE README.md "$out/$name/"
cp -R deploy "$out/$name/"
cp -R shared/package.json shared/src "$out/$name/shared/"
cp -R server/package.json server/src "$out/$name/server/"
cp -R web/package.json web/dist "$out/$name/web/"
cp scripts/package.json "$out/$name/scripts/"
tar -czf "$name.tar.gz" -C "$out" "$name"
echo "$name.tar.gz"
