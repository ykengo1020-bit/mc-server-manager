#!/bin/sh
# MCSMActions プラグインをビルドする (JDK 8以上)。Bukkit APIの最小限のスタブに対してコンパイルします
set -e
cd "$(dirname "$0")"
rm -rf out && mkdir -p out/stubs out/classes
javac --release 8 -d out/stubs $(find stubs/src -name "*.java")
javac --release 8 -encoding UTF-8 -cp out/stubs -d out/classes $(find src -name "*.java")
cp resources/plugin.yml out/classes/
(cd out/classes && jar cf ../MCSMActions.jar .)
echo "done: plugin/out/MCSMActions.jar"
