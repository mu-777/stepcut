# STATUS

## 更新
2026-11-30

## ブランチ
claude/zoom-after-video(main 315f3fc から。PR はまだ作っていない)

## ゴール
映像の後(読み上げを待つ自動保持の間)に置いたズームを、エラーにせず使えるようにする(決定: docs/decisions/20261031-zoom-model.md)

## 現在地
- 映像の後に始まるズームは保持を作らず、ズームの終わりまで最終フレームでステップを伸ばすようにした(src/core/timeline.ts の resolveHolds / stepDuration)。`holds` に書いた保持が映像の後にあるのは今までどおりエラー
- ステップをまとめるときは、そのズームを hold: false にし、映像の中の保持(拡大側)は明示した保持にして尺を保つ(src/core/edit.ts の mergeSteps)
- タイムラインでは、映像の後のズームの終わりの端・帯を引くと、ポインターと同じくステップの終わりで一度止まり、さらに引くと伸ばす(src/renderer/src/timeline.tsx の tailStop)
- 要件 TIM-03・ZM-09・concepts.md・project-format.md(スキルの写しも)・決定記録を更新。npm run check、CLI の validate / inspect / export、Playwright でのドラッグの確認(test-output/tail-zoom/)は通した
- 同じ作業ツリーに、別作業の未コミットの変更がある(App.tsx、use-clipboard.ts、.claude/rules/renderer-input.md、決定記録の Z キーの不採用案)
- 以前から: PR #34 の lp-media の CI で紹介ページの動画・画像を作り直せる。ランナーに日本語の OS 標準の声がない件は docs/handoff-os-tts-no-voice.md で引き継ぎ

## 次にやること
- ユーザー: アプリで、読み上げが映像より長いステップの延長部分にズームを置き、エラーが出ないこと・終わりの端を引くとステップの終わりで一度止まり、さらに引くと伸びることを確かめる。よければ PR を作ってマージする
- 別の担当者: docs/handoff-os-tts-no-voice.md の不具合

## 課題・ブロッカー
- この Windows 機の ui-smoke は「クリップ端のドラッグで Out が詰まる」で止まる(変更前の main でも同じ。原因は未確認)。今回の変更でも ui-smoke は流していない
- tts の単体テストがときどき時間切れ、ui-smoke が最後の app.close() で終わらないことがある(以前から)

## 未決事項
- 履歴の増え方(1 回約 9 MB)が重くなったら R2 に移すかを見直す
- 以前から: 英語の文面の確認、ステップの録画の選択欄の扱い、空の画面へのロゴ・初回の案内ほか
