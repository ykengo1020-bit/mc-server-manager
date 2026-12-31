# Shardhub

Minecraft のサーバーを、ボタンだけで作って・動かして・管理できる Windows 用デスクトップアプリです。
ハブ鯖(プロキシ)で複数のサーバーをつなぐ使い方と、サーバーを1つずつ直接動かす使い方の両方に対応しています。

## ダウンロード

[Releases](https://github.com/ykengo1020-bit/mc-server-manager/releases/latest) から `Shardhub-vX.X.X-win-x64.zip` をダウンロードして、好きな場所に展開し、`Shardhub.exe` をダブルクリックします。
インストールは不要です。Java はサーバーに合わせて自動でダウンロードされます。

一度入れたあとは、アプリが新しい版を自動で見つけてダウンロードします(左下の「新しいバージョン」を押すと更新)。

> Windows の SmartScreen で「WindowsによってPCが保護されました」と出た場合は、「詳細情報」→「実行」を押してください(署名をしていないアプリのため)。

## できること

**サーバーを作る**
- Paper / Spigot / Vanilla / Fabric / Forge / NeoForge と、統合版 (Bedrock) の公式サーバーに対応。バージョンを選ぶだけで作成
- ワールドの種類 (フラット・アンプリファイド・シングルバイオームなど) と、フラットの地層をボタンや文で決められる
- modpack の zip / .mrpack をドロップするだけでサーバーを作成 (Modrinth・CurseForge・サーバーパック)
- 今あるサーバーのフォルダの取り込み・サーバーの複製

**つなぐ**
- ハブモード: Velocity のプロキシ + ハブ鯖。`/server 名前` やGUIメニューでサーバー間を移動
- 単体モード: 1つずつ直接接続。右クリックでハブ ⇄ 単体 を移動
- LAN の「マルチプレイ」に表示・ファイアウォールの自動設定
- Geyser / Floodgate で統合版(スマホ・Switch など)からも参加
- playit.gg で家の外から参加

**管理する**
- コンソール / 日本語のプロパティ編集 / ホワイトリスト・OP・BAN
- プラグイン・MOD を Modrinth / CurseForge から検索して追加・更新・オン/オフ(前提MODも自動)
- CPU・メモリのグラフ、オンラインのプレイヤー
- ファイルの編集、バックアップと復元、スケジュール(自動再起動・自動バックアップ)
- クラッシュしたときに原因と直し方を日本語で表示
- 友達用 modpack (.mrpack) の書き出し
- NPC・アイテム・GUIメニューでコマンドを実行する専用プラグイン (MCSMActions)
- Discord 通知、スマホのブラウザから操作、フォルダ分け

## 開発

```
npm install
npm start
```

配布用のファイルは `sh scripts/build-release.sh` で `release/` に作られます。

```
main.js / preload.js   Electron のメインプロセス
src/                   サーバーの作成・起動・設定などの処理
renderer/              画面 (HTML / CSS / JS)
bundled/               ハブ用プラグイン MCSMActions.jar
plugin/                MCSMActions プラグインのソース (Java 8 / Bukkit API)
scripts/               配布ファイルの作成
```

## データの保存場所

- サーバー: `ドキュメント\MCServerManager`
- Java: `%LOCALAPPDATA%\MCServerManager\runtimes`
- アプリの設定: `%APPDATA%\Shardhub`
