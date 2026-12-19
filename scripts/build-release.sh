#!/bin/sh
# Windows用の配布ファイルを作る (Linux / macOS / WSL で実行)
#   必要: node, npx (@electron/asar), zip, unzip
#   使い方: sh scripts/build-release.sh [electronのzip]
set -e
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
ELECTRON_ZIP=${1:-"$HOME/.cache/electron/electron-v33.4.11-win32-x64.zip"}
OUT=release
rm -rf "$OUT" && mkdir -p "$OUT/src-app" "$OUT/MC Server Manager"

# app.asar (アプリ本体)
cp -r boot.js main.js preload.js src renderer bundled "$OUT/src-app/"
node -e "const p=require('./package.json');require('fs').writeFileSync('$OUT/src-app/package.json',JSON.stringify({name:p.name,productName:p.productName,version:p.version,main:p.main,description:p.description},null,2))"
npx --yes @electron/asar pack "$OUT/src-app" "$OUT/app.asar"

# Electronの実行ファイル一式 + app.asar
unzip -q "$ELECTRON_ZIP" -d "$OUT/MC Server Manager"
mv "$OUT/MC Server Manager/electron.exe" "$OUT/MC Server Manager/MC Server Manager.exe"
rm -f "$OUT/MC Server Manager/resources/default_app.asar"
# exeのアイコンとバージョン情報を書きかえる (resedit / pe-library が入っているときだけ)
if [ -d tools/node_modules/resedit ]; then
  node tools/seticon.mjs "$OUT/MC Server Manager/MC Server Manager.exe" renderer/assets/icon.ico "$VERSION" "MC Server Manager"
fi
cp "$OUT/app.asar" "$OUT/MC Server Manager/resources/app.asar"
cp renderer/assets/icon.ico "$OUT/MC Server Manager/icon.ico"
(cd "$OUT" && zip -qr -9 "MC-Server-Manager-v$VERSION-win-x64.zip" "MC Server Manager")
# インストーラーとポータブル版 (makensis があるときだけ)
if command -v makensis >/dev/null 2>&1; then
  ICON="$PWD/renderer/assets/icon.ico"
  SRC="$PWD/$OUT/MC Server Manager"
  makensis -V2 -DVERSION="$VERSION" -DSRCDIR="$SRC" -DICON="$ICON" -DOUTFILE="$PWD/$OUT/MC-Server-Manager-v$VERSION-Setup.exe" scripts/installer.nsi
  makensis -V2 -DVERSION="$VERSION" -DSRCDIR="$SRC" -DICON="$ICON" -DBUILD="$(date +%s)" -DOUTFILE="$PWD/$OUT/MC-Server-Manager-v$VERSION-Portable.exe" scripts/portable.nsi
fi
rm -rf "$OUT/src-app"
echo "done:"; ls -l "$OUT"/*.zip "$OUT"/*.exe "$OUT"/app.asar 2>/dev/null
