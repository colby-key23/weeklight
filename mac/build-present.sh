#!/bin/bash
# Builds "Weeklight Present.app" (church presentation software) from ../present.
# Needs a Mac with the Xcode command line tools (install them with: xcode-select --install).
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(cd .. && pwd)"
APP="$ROOT/build/Weeklight Present.app"

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/Present"

echo "Compiling…"
BINS=()
for arch in arm64 x86_64; do
  swiftc -O -parse-as-library -target "$arch-apple-macos13.0" \
    -framework AppKit -framework WebKit -framework Network \
    Present/PresentApp.swift -o "$ROOT/build/WeeklightPresent-$arch"
  BINS+=("$ROOT/build/WeeklightPresent-$arch")
done
lipo -create "${BINS[@]}" -output "$APP/Contents/MacOS/Weeklight Present"
rm -f "${BINS[@]}"

cp Present/Info.plist "$APP/Contents/Info.plist"
printf 'APPL????' > "$APP/Contents/PkgInfo"
cp Weeklight.icns "$APP/Contents/Resources/Weeklight.icns"
cp -R "$ROOT/present/." "$APP/Contents/Resources/Present/"

echo "Signing (ad hoc)…"
codesign --force --deep --sign - "$APP"

rm -f "$ROOT/build/Weeklight-Present-mac.zip"
ditto -c -k --keepParent "$APP" "$ROOT/build/Weeklight-Present-mac.zip"

echo "Done: $APP"
echo "Drag it into Applications, or run: open \"$APP\""
