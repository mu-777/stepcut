---
paths:
  - "src/main/**/*.ts"
  - "src/core/validate.ts"
  - "src/shared/messages.ts"
  - "src/renderer/src/i18n.ts"
  - "src/renderer/src/exporter.ts"
  - "src/renderer/src/cli-jobs.ts"
  - "src/renderer/src/media.ts"
---

# 利用者に出すエラー・警告の文言

(docs/decisions/20261116-message-i18n.md)

- 日英を併記した文、日本語だけの文を直書きしない。`src/shared/messages.ts` の `MESSAGE_EN` にコードと英語の文を足し、`src/renderer/src/i18n.ts` の `MESSAGE_JA` に日本語を足す(抜けると型チェックで落ちる)
- メインで投げるエラーは `new AppError(code, params)`。IPC は `index.ts` の `handle()` で登録する(`ipcMain.handle` を直接使うとコードが画面に届かない)
- 画面でエラーを文にするときは `errorText(e)`(`(e as Error).message` を出さない)。`Msg` は `msgText(m)`
- メインのダイアログ・メニューの文字は `src/main/i18n.ts` の `mt()`
- CLI の出力は英語。メインの CLI は `formatEn`、書き出しの非表示の画面は言語が en なので `msgText` のままでよい
- `path`(`steps[0].zooms[1].end` など)は訳さない
- 文は「何が起きたか。どうすれば直るか」の 2 つを短く書く(「VOICEVOX が無効です。アプリの設定で有効にしてください」)。直し方が分からない文(「〜できません」だけ)にしない。直す場所はアプリの画面の名前(アプリの設定・プロジェクトの設定)で書く
- 直さずに避ける道(問題のものを消す・別のものを使う)があれば、直し方に続けて短く添える(「ずらすか、片方を消してください」「または読み上げを消してください」)。添えるのは、それで本当に問題が消えるものだけ(問題の一覧の素材は、ステップが使うものだけを出すので、使うステップを消せば消える)
- 失敗のあとの操作は、その場で押せるボタンに合わせて書く(問題の一覧の「場所を選ぶ…」「再試行」)。読み上げの失敗は、再試行・アプリの設定を閉じる・プロジェクトの変更で作り直す(App の読み上げの effect)
- 別の Msg に埋め込まれる文(`engineFallback` の `{reason}` など)は、単体でも埋め込んでも読める形にする
- `speechFailed` / `speechFailedZero` の `{detail}` は直し方まで含む文にする(入れ物の側に直し方を書くと二重になる)。読み上げの失敗は `speechErrorText` で文にする(AppError はそのまま、それ以外は `speechEngineError` で直し方を添える)
- 画面の問題の一覧は場所を取らないようにする。同じ文が並ぶもの(読み上げの失敗)はステップをまとめて 1 行にする(`groupSpeechErrors`)
