#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
bundle="$build/PICOLLA Folder.app"
mkdir -p "$bundle/Contents/MacOS" "$bundle/Contents/Resources"
for arch in arm64 x86_64; do
    xcrun swiftc -O -module-cache-path "$build/cache" -target "${arch}-apple-macos13.0" mac-helper/FolderImport.swift mac-helper/main.swift -o "$build/$arch"
done
lipo -create "$build/arm64" "$build/x86_64" -output "$bundle/Contents/MacOS/FolderImport"
cp -R dist/photos "$bundle/Contents/Resources/"
cp mac-helper/Info.plist "$bundle/Contents"
cp dist/index.html dist/app.js dist/style.css "$bundle/Contents/Resources"
codesign --force --sign - "$bundle"
codesign --verify --strict "$bundle"
ditto -c -k --keepParent "$bundle" dist/PICOLLA-Folder-Mac.zip
