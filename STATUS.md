# STATUS

## 更新
2026-11-29

## ブランチ
claude/windows-video-ci-github-actions-upw54p(main 3f0841c を取り込み済み)

## ゴール
紹介ページの動画と画像(site/public/media/)を GitHub Actions の Windows で作り直し、PR のブランチにコミットできるようにする(決定: docs/decisions/20261116-lp-media-ci.md)

## 現在地
- PR #34 の lp-media の CI(windows-latest、PR に lp-media ラベルで起動)が日英とも最後まで通り、site/public/media/ をブランチにコミットした(最新は run 46301658932、コミット 687737b)
- 音声なしの動画は読み上げを外し、長さを文字数から見積もる(Azure を呼ばない)。Azure は使い方の動画と、app.png 用の読み上げを残したプロジェクト(test-output/lp-media/app/)だけ。app.png もこの形で撮れた(読み上げの欄・帯が出る、最新の画面)。この形で CI を通した(音声なしの動画の長さは Azure で読んだ版と ±0.7 秒以内)
- スキル /release に、紹介ページの動画を作り直すかを毎回ユーザーに聞き、作り直すならリリースの PR に lp-media ラベルを付ける手順(Phase 4b)を足した(まだ実際のリリースでは使っていない)
- ランナーに日本語の OS 標準の声がなく書き出しが止まる件は、別の担当者に引き継ぎ(docs/handoff-os-tts-no-voice.md)
- 確かめた: 使い方の動画に日英とも音声あり、使い方・ヒーロー・app.png の場面を目で確認

## 次にやること
- ユーザー: 作り直した動画と画像の確認(PR #34 の Artifacts の sheets、ブランチの site/public/media/)。よければ PR #34 をマージする
- 別の担当者: docs/handoff-os-tts-no-voice.md の不具合

## 課題・ブロッカー
- この Windows 機の ui-smoke は「クリップ端のドラッグで Out が詰まる」で止まる(変更前の main でも同じ。原因は未確認)
- tts の単体テストがときどき時間切れ、ui-smoke が最後の app.close() で終わらないことがある(以前から)

## 未決事項
- 履歴の増え方(1 回約 9 MB)が重くなったら R2 に移すかを見直す(決定記録の再検討の条件)
- 以前から: 英語の文面の確認、ステップの録画の選択欄の扱い、空の画面へのロゴ・初回の案内ほか(main の STATUS.md)
