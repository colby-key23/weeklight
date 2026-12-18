#!/bin/bash
# Builds Weeklight.app from this folder. Needs a Mac with the Xcode command line tools
# (install them with: xcode-select --install).
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(cd .. && pwd)"
OUT="$ROOT/build/Weeklight.app"

rm -rf "$OUT"
mkdir -p "$OUT/Contents/MacOS" "$OUT/Contents/Resources/Planner"

echo "Compiling…"
ARCHS=(arm64 x86_64)
BINS=()
for arch in "${ARCHS[@]}"; do
  swiftc -O -parse-as-library -target "$arch-apple-macos13.0" \
    -framework AppKit -framework WebKit -framework CryptoKit \
    WeeklightApp.swift Updater.swift DockIcon.swift -o "$ROOT/build/Weeklight-$arch"
  BINS+=("$ROOT/build/Weeklight-$arch")
done
lipo -create "${BINS[@]}" -output "$OUT/Contents/MacOS/Weeklight"
rm -f "${BINS[@]}"

cp Info.plist "$OUT/Contents/Info.plist"
printf 'APPL????' > "$OUT/Contents/PkgInfo"
cp Weeklight.icns "$OUT/Contents/Resources/Weeklight.icns"
cp logo-mark.png "$OUT/Contents/Resources/logo-mark.png"
cp -R "$ROOT/web/." "$OUT/Contents/Resources/Planner/"

echo "Signing (ad hoc, for this Mac)…"
codesign --force --deep --sign - "$OUT"

echo "Done: $OUT"
echo "Drag it into Applications, or run: open \"$OUT\""
