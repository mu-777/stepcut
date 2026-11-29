# STATUS

## 更新
2026-11-29

## ブランチ
claude/intelligent-shannon-jentwp(main 1973448 を取り込み済み)

## ゴール
v0.2.0 をリリースする(手順: .claude/skills/release/SKILL.md)

## 現在地
- CHANGELOG に v0.2.0 の節を書いた(今回から「変わったこと(システム) | ユーザーにとって」の 2 列の表。決まりは release スキルの Phase 2)
- package.json を 0.2.0 に上げた。タグは CI が打つ
- v0.1.0 のプロジェクトファイル(in / out)は開けない。利用者がまだいないため読み替えは足さず、CHANGELOG の「互換性」に書いた
- 日本語の声がない Windows で日本語を OS 標準の声で読ませると書き出しが止まる件は仕様とした(Azure・VOICEVOX を使うか、読み上げを消せば書き出せる)
- PR #35 を作り、lp-media で紹介ページの動画と画像を作り直して取り込んだ(run 46313357661。1 回目は Chocolatey の 503 で落ちて再実行)。使い方の動画の音声(日英)と場面、app.png(日英)を確かめた
- Cloudflare の Workers Builds は PR #34 と同じく 0 秒で failure(PR の変更とは関係なし。原因は未確認)

## 次にやること
- ユーザー: 動画と画像を確認し、PR #35 をマージする
- ユーザーが PR をマージしたら、release の run・Release の本文・添付の exe を確かめる(スキルの Phase 5)

## 課題・ブロッカー
- tts の単体テスト(service.test.ts の待ち行列のタイムアウト)が、全体で走らせたときにときどき時間切れになる(以前から)
- ui-smoke が最後の app.close() で終わらないことがある(以前から)

## 未決事項
- docs/handoff-os-tts-no-voice.md は仕様と決まったので、消すか決定記録にするかを決める
- 履歴の増え方(1 回約 9 MB)が重くなったら R2 に移すかを見直す
- 以前から: 英語の文面の確認、ステップの録画の選択欄の扱い、空の画面へのロゴ・初回の案内ほか
