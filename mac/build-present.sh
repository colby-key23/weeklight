#!/bin/bash
# Builds "SG Present.app", the native Mac app in mac/SGPresent (Swift and SwiftUI).
# Needs a Mac with Xcode or the Xcode command line tools (install them with: xcode-select --install).
#   mac/build-present.sh          build the app into build/
#   mac/build-present.sh --test   run the tests first
set -euo pipefail
cd "$(dirname "$0")/SGPresent"
ROOT="$(cd ../.. && pwd)"
APP="$ROOT/build/SG Present.app"

if [ "${1:-}" = "--test" ]; then
  echo "Testing…"
  swift test
fi

echo "Compiling (Apple silicon and Intel)…"
swift build -c release --arch arm64 --arch x86_64
BIN="$(swift build -c release --arch arm64 --arch x86_64 --show-bin-path)/SGPresent"

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BIN" "$APP/Contents/MacOS/SG Present"
cp Info.plist "$APP/Contents/Info.plist"
printf 'APPL????' > "$APP/Contents/PkgInfo"
cp ../Weeklight.icns "$APP/Contents/Resources/Weeklight.icns"

echo "Signing (ad hoc)…"
codesign --force --deep --sign - "$APP"

rm -f "$ROOT/build/SG-Present-mac.zip"
ditto -c -k --keepParent "$APP" "$ROOT/build/SG-Present-mac.zip"

echo "Done: $APP"
echo "Drag it into Applications, or run: open \"$APP\""
