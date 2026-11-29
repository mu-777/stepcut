// LP(site/)に載せる動画と画像を、StepCut 自身で作る。手順と絵コンテは docs/lp-media.md。
//   Linux:   xvfb-run -a -s "-screen 0 1600x1000x24" node scripts/make-lp-media.cjs
//   Windows: node scripts/make-lp-media.cjs
//   使い方の動画だけ、手で直したプロジェクトから書き出し直す: 上のコマンドの最後に --howto-export
// 前提: npm run build 済み、ffmpeg と Playwright がある。
//   編集画面の画像だけ撮り直す(直前に作ったプロジェクトを使う): --screens
//   --overwrite-narrated: 置いてある音声付きの使い方の動画を、無音のものでも上書きする
//   --require-narration: 使い方の動画が Azure AI Speech で読まれなかったら(無音・OS 標準の声で代替)失敗にする(CI 用)
//   --lang en: 英語のページ用(アプリの画面・例の画面・テロップを英語にし、site/public/media/en/ に置く)。既定は ja
// 環境変数: LP_SPEECH_ENGINE(使い方の動画の読み上げエンジン。既定は azure)、
//   LP_SPEECH_VOICE(声の ID。既定は ja-JP-NanamiNeural、--lang en では en-US-JennyNeural)
//
// 1. 例の画面(site/media-src/sample-app.html)をブラウザで操作して録画する
// 2. その録画に、テロップ・四角・ズーム・矢印・ポインターを付けたプロジェクト(.stepcut.json)を書く
// 3. StepCut の CLI で mp4 に書き出す(ヒーロー用と、使いみちの 3 例)
// 4. StepCut でそのプロジェクトを開いた画面を撮る
// 5. StepCut を操作するところを録画し、その録画も StepCut で「使い方」の動画にする
// 途中のファイルは test-output/lp-media/、使い方の動画のプロジェクトと録画は test-output/lp-howto/、
// できたものは site/public/media/ に置く(--lang en では、それぞれ -en を付けたフォルダーと media/en/)。
const { chromium, _electron: electron } = require("playwright");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

// VS Code の中から起動すると引き継がれ、Electron(CLI・アプリ)が Node として起動してしまう
delete process.env.ELECTRON_RUN_AS_NODE;

const langAt = process.argv.indexOf("--lang");
const lang = langAt >= 0 ? process.argv[langAt + 1] : "ja";
if (lang !== "ja" && lang !== "en") throw new Error(`--lang は ja か en: ${lang}`);
const suffix = lang === "ja" ? "" : `-${lang}`;
const root = path.resolve(__dirname, "..");
const work = path.join(root, "test-output", `lp-media${suffix}`);
const howtoDir = path.join(root, "test-output", `lp-howto${suffix}`);
const outDir = path.join(root, "site", "public", "media", ...(lang === "ja" ? [] : [lang]));

// 言語ごとの文。テロップ・読み上げ・画面に置く文字と、アプリの画面で押すボタンの名前(src/renderer/src/i18n.ts と同じ文言)
const TEXT = {
  ja: {
    heroOpen: "左のメニューから「設定」を開きます",
    heroMail: "「メール通知」をオンにします",
    heroSave: "最後に「保存」を押します",
    kindText: "ここをオンにします",
    stepsOpen: "左のメニューから「申請」を開きます",
    stepsSubject: "交通費(大阪への出張)",
    stepsAmount: "12800",
    stepsType: "件名と金額を入力します(早送り)",
    stepsSend: "「送信」を押します",
    demoOverview: "売上の動きを、ひと目で確認できます",
    demoGrowth: "前の月より増加",
    demoSwitch: "期間を切り替えると、すぐに反映されます",
    slides1: "申請は、ブラウザーから出せるようになります",
    slides2: "申請すると、上長に通知が届きます",
    howtoAdd: "録画を追加します",
    howtoAddSpeech: "まず、録画を追加します。",
    howtoSplit: "説明の区切りで、ステップに分けます",
    howtoCaption: "テロップは、プレビューの上で書けます",
    howtoCaptionSpeech:
      "テロップは、プレビューの上で書けます。右の設定にも同じ文が入り、読み上げが付きます。",
    // 読み上げが 2 文目(右の設定にも…)に入る時刻(ステップ内の秒)。ズームの枠をここから右の欄へ移す
    howtoCaptionPanelAt: 2.8,
    howtoZoom: "ズームは、見せたい範囲を枠で囲みます",
    howtoPlay: "再生して、その場で確かめられます",
    howtoObject: "四角や矢印も、プレビューの上に置けます",
    howtoExport: "「書き出し」を押します",
    howtoExportSpeech: "最後に、書き出しを押します。",
    howtoWait: "書き出しが終わるまで待ちます(早送り)",
    howtoWaitSpeech: "書き出しが終わるまで、少し待ちます。",
    howtoDone: "mp4 ができました",
    howtoDoneSpeech: "mp4 ができました。",
    howtoResult: "できあがった動画",
    howtoResultSpeech: "書き出した動画は、このように仕上がります。",
    uiCaption: "テロップ",
    uiZoom: "ズーム",
    uiBox: "四角",
    uiExport: "書き出し",
    voice: "ja-JP-NanamiNeural",
  },
  en: {
    heroOpen: "Open Settings from the menu on the left",
    heroMail: "Turn on Email alerts",
    heroSave: "Finally, click Save",
    kindText: "Turn this on",
    stepsOpen: "Open Requests from the menu on the left",
    stepsSubject: "Travel (Chicago trip)",
    stepsAmount: "128",
    stepsType: "Enter the subject and amount (sped up)",
    stepsSend: "Click Submit",
    demoOverview: "See how sales are trending at a glance",
    demoGrowth: "Up from last month",
    demoSwitch: "Switch the period and the chart updates instantly",
    slides1: "Requests can now be submitted from your browser",
    slides2: "Once you submit, your manager is notified",
    howtoAdd: "Add a recording",
    howtoAddSpeech: "First, add a recording.",
    howtoSplit: "Split it into steps where the explanation changes",
    howtoCaption: "Type captions right on the preview",
    howtoCaptionSpeech:
      "Type captions right on the preview. The same text appears in the settings on the right, and it is read aloud.",
    howtoCaptionPanelAt: 2.4,
    howtoZoom: "For a zoom, draw a box around the area to show",
    howtoPlay: "Play it back to check on the spot",
    howtoObject: "Boxes and arrows go on the preview too",
    howtoExport: "Click Export",
    howtoExportSpeech: "Finally, click Export.",
    howtoWait: "Wait for the export to finish (sped up)",
    howtoWaitSpeech: "Wait a moment for the export to finish.",
    howtoDone: "The mp4 is ready",
    howtoDoneSpeech: "The mp4 is ready.",
    howtoResult: "The finished video",
    howtoResultSpeech: "Here is what the exported video looks like.",
    uiCaption: "Caption",
    uiZoom: "Zoom",
    uiBox: "Box",
    uiExport: "Export",
    voice: "en-US-JennyNeural",
  },
}[lang];
// 例の画面(site/media-src/)の URL。英語は ?lang=en で切り替える
const sampleUrl = (html) =>
  `${pathToFileURL(path.join(root, "site/media-src", html)).href}${lang === "ja" ? "" : `?lang=${lang}`}`;
const howtoOnly = process.argv.includes("--howto-export");
if (!howtoOnly && !process.argv.includes("--screens")) fs.rmSync(work, { recursive: true, force: true });
for (const dir of [work, howtoDir, outDir]) fs.mkdirSync(dir, { recursive: true });

const linux = process.platform === "linux";
const electronBin = require(path.join(root, "node_modules/electron"));
const sandboxArgs = linux ? ["--no-sandbox"] : [];
const W = 1280;
const H = 720;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ffmpeg = (...args) => execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...args]);

// StepCut の CLI。結果の JSON と出力はファイルで受ける(標準出力をパイプで受けると終わらないことがある)。
// 失敗したら、出力と結果をログに出してから止める(CI では途中のファイルを見られないため)
function cli(command, project, ...args) {
  const base = path.join(work, `result-${command}-${path.basename(project)}`);
  const result = `${base}.json`;
  const log = `${base}.log`;
  const fd = fs.openSync(log, "w");
  const r = spawnSync(electronBin, [root, ...sandboxArgs, command, project, ...args, "--result", result], {
    cwd: root,
    stdio: ["ignore", fd, fd],
  });
  fs.closeSync(fd);
  const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "(なし)");
  if (r.status !== 0 && command !== "validate") {
    console.error(`CLI の ${command} が失敗(終了コード ${r.status}${r.error ? `、${r.error.message}` : ""})`);
    console.error(`出力:\n${read(log)}\n結果:\n${read(result)}`);
    throw new Error(`CLI の ${command} が失敗: ${path.basename(project)}`);
  }
  return JSON.parse(fs.readFileSync(result, "utf8"));
}

// Playwright の録画は、ページを作った時刻(t0)より遅れて始まることがある(Windows で 1〜2 秒)。
// 閉じた時刻と動画の長さの差を遅れとみなし、覚えた時刻をその分だけ戻して録画の時刻にそろえる
function alignMarks(marks, closedAt, video) {
  const out = execFileSync("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "csv=p=0",
    video,
  ]);
  const lag = closedAt - Number(String(out).trim());
  if (!(lag > 0.1)) return marks;
  console.log(
    `  ${path.basename(video)}: 録画の始まりが ${lag.toFixed(2)} 秒遅れていたので、時刻をそろえました`,
  );
  for (const m of Object.values(marks)) if (typeof m.t === "number") m.t = round(Math.max(0, m.t - lag));
  return marks;
}

// 1. 例の画面を操作して録画する。押した時刻と場所を覚えておき、プロジェクトの時刻と座標に使う
async function record() {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: W, height: H },
    recordVideo: { dir: work, size: { width: W, height: H } },
  });
  const page = await context.newPage();
  const t0 = Date.now();
  await page.goto(sampleUrl("sample-app.html"));
  const marks = {};
  const press = async (name, selector) => {
    const el = page.locator(selector);
    const b = await el.boundingBox();
    await el.click();
    marks[name] = { t: (Date.now() - t0) / 1000, box: b };
  };
  await sleep(2500);
  await press("settings", "#nav-settings");
  await sleep(4500);
  await press("mail", "#mail");
  await sleep(3000);
  marks.row = { box: await page.locator(".row").first().boundingBox() };
  marks.label = { box: await page.locator("#mail-label").boundingBox() };
  await press("save", "#save");
  await sleep(3000);
  marks.end = { t: (Date.now() - t0) / 1000 };
  const video = page.video();
  await context.close();
  const closedAt = (Date.now() - t0) / 1000;
  const webm = await video.path();
  await browser.close();
  const mp4 = path.join(work, "sample-app.mp4");
  ffmpeg("-i", webm, "-r", "30", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", "-an", mp4);
  return alignMarks(marks, closedAt, mp4);
}

const center = (b) => ({ x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) });
const round = (n) => Math.round(n * 100) / 100;

// 2. プロジェクトを書く。各ステップは「押す 1.5 秒前」から「押した 1.5 秒後」まで
function buildSteps(m) {
  const lead = 1.5;
  const pointerTo = (to, from) => ({
    mode: "line",
    path: [
      { t: 0.3, x: from.x, y: from.y },
      { t: lead - 0.1, x: to.x, y: to.y },
    ],
    click: true,
    enter: "fade",
  });
  const settings = center(m.settings.box);
  const mail = center(m.mail.box);
  const save = center(m.save.box);
  const pad = (b, p) => ({
    x: Math.round(b.x - p),
    y: Math.round(b.y - p),
    w: Math.round(b.width + p * 2),
    h: Math.round(b.height + p * 2),
  });
  // ズームの枠: 「メール通知」の行を中心に、録画と同じ縦横比で
  const zw = 760;
  const zh = Math.round((zw * H) / W);
  const rowC = center(m.row.box);
  const zoomRect = {
    x: Math.round(rowC.x - zw / 2),
    y: Math.max(0, Math.round(rowC.y - zh / 2 + 40)),
    w: zw,
    h: zh,
  };
  return [
    {
      id: "open-settings",
      source: "rec",
      segments: [{ in: round(m.settings.t - lead), out: round(m.settings.t + 1.5) }],
      caption: { text: TEXT.heroOpen },
      speech: {},
      shapes: [{ type: "rect", start: 0.2, end: lead + 0.2, rect: pad(m.settings.box, -4), enter: "fade" }],
      pointers: [pointerTo(settings, { x: 520, y: 420 })],
    },
    {
      id: "turn-on-mail",
      source: "rec",
      segments: [{ in: round(m.mail.t - lead), out: round(m.mail.t + 1.8) }],
      caption: { text: TEXT.heroMail },
      speech: {},
      zooms: [{ start: 0.3, end: lead + 1.4, hold: false, keys: [{ t: 0.3, rect: zoomRect }] }],
      pointers: [pointerTo(mail, { x: mail.x - 170, y: mail.y + 70 })],
    },
    {
      id: "save",
      source: "rec",
      segments: [{ in: round(m.save.t - lead), out: round(m.save.t + 2) }],
      caption: { text: TEXT.heroSave },
      speech: {},
      shapes: [
        {
          type: "arrow",
          start: 0.2,
          end: lead + 0.3,
          from: { x: save.x - 230, y: save.y },
          to: { x: Math.round(m.save.box.x - 14), y: save.y },
          enter: "fade",
        },
      ],
      pointers: [pointerTo(save, { x: save.x - 60, y: save.y + 110 })],
    },
  ];
}

// ---- 使いみちの 3 例(操作の手順・製品のデモ・資料の解説)。例ごとに違う機能を使う ----

// 例の画面をブラウザーで開いて録画する。run の中の press(名前, セレクター) で、押した時刻と位置を覚える
async function recordScreen(html, out, run) {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: W, height: H },
    recordVideo: { dir: work, size: { width: W, height: H } },
  });
  const page = await context.newPage();
  const t0 = Date.now();
  await page.goto(sampleUrl(html));
  const marks = {};
  const now = () => (Date.now() - t0) / 1000;
  const box = (selector) => page.locator(selector).boundingBox();
  const press = async (name, selector) => {
    const b = await box(selector);
    await page.locator(selector).click();
    marks[name] = { t: now(), box: b };
  };
  await run({ page, marks, now, box, press });
  marks.end = { t: now() };
  const video = page.video();
  await context.close();
  const closedAt = now();
  const webm = await video.path();
  await browser.close();
  ffmpeg(
    "-i",
    webm,
    "-r",
    "30",
    "-c:v",
    "libx264",
    "-crf",
    "16",
    "-pix_fmt",
    "yuv420p",
    "-an",
    path.join(work, out),
  );
  return alignMarks(marks, closedAt, path.join(work, out));
}

const pad = (b, p) => ({
  x: Math.round(b.x - p),
  y: Math.round(b.y - p),
  w: Math.round(b.width + p * 2),
  h: Math.round(b.height + p * 2),
});
// 押す場所へ動いてクリックするポインター。at はクリックの時刻(ステップ内)
const clickAt = (b, at) => {
  const to = center(b);
  return {
    mode: "line",
    path: [
      { t: Math.max(0.1, at - 1), x: to.x + 120, y: to.y + 130 },
      { t: at, x: to.x, y: to.y },
    ],
    click: true,
    enter: "fade",
  };
};

// 例 1 操作の手順: ステップの切り分け・ポインター・四角・早送り(入力している間)
async function makeProcedure() {
  const m = await recordScreen(
    "sample-app.html",
    "use-steps-src.mp4",
    async ({ page, marks, now, press }) => {
      await sleep(2200);
      await press("requests", "#nav-requests");
      await sleep(2200);
      marks.typeStart = { t: now() };
      await page.locator("#subject").pressSequentially(TEXT.stepsSubject, { delay: 260 });
      await page.locator("#amount").pressSequentially(TEXT.stepsAmount, { delay: 260 });
      marks.typeEnd = { t: now() };
      await sleep(1800);
      await press("send", "#send");
      await sleep(2600);
    },
  );
  const lead = 1.5;
  const steps = [
    {
      id: "open",
      source: "rec",
      segments: [{ in: round(m.requests.t - lead), out: round(m.requests.t + 1.5) }],
      caption: { text: TEXT.stepsOpen },
      speech: {},
      shapes: [{ type: "rect", start: 0.2, end: lead + 0.2, rect: pad(m.requests.box, -4), enter: "fade" }],
      pointers: [clickAt(m.requests.box, lead - 0.1)],
    },
    {
      id: "type",
      source: "rec",
      segments: [{ in: round(m.typeStart.t - 0.2), out: round(m.typeEnd.t + 0.4) }],
      speed: 3,
      caption: { text: TEXT.stepsType },
      speech: {},
    },
    {
      id: "send",
      source: "rec",
      segments: [{ in: round(m.send.t - lead), out: round(m.send.t + 2) }],
      caption: { text: TEXT.stepsSend },
      speech: {},
      shapes: [{ type: "rect", start: 0.2, end: lead + 0.2, rect: pad(m.send.box, 8), enter: "fade" }],
      pointers: [clickAt(m.send.box, lead - 0.1)],
    },
  ];
  const project = writeProject("use-steps", steps, { source: "use-steps-src.mp4" });
  exportVideo(project, "use-steps", 1.2);
  return project;
}

// 例 2 製品のデモ: 動くズーム・止めて見せる(保持)・テキスト・画像(ロゴ)・フェード
async function makeDemo() {
  const m = await recordScreen("sample-dashboard.html", "use-demo-src.mp4", async ({ marks, box, press }) => {
    marks.kpis = { box: await box(".kpis") };
    marks.growth = { box: await box("#growth") };
    marks.panel = { box: await box(".panel") };
    await sleep(5500);
    await press("weekly", "#weekly");
    await sleep(3500);
  });
  fs.copyFileSync(path.join(root, "build/icon.png"), path.join(work, "logo.png"));
  // 箱を中心に、録画と同じ縦横比の枠
  const frame = (b, w) => {
    const c = center(b);
    const h = Math.round((w * H) / W);
    return {
      x: Math.min(W - w, Math.max(0, Math.round(c.x - w / 2))),
      y: Math.min(H - h, Math.max(0, Math.round(c.y - h / 2))),
      w,
      h,
    };
  };
  const logo = {
    type: "rect",
    start: 0,
    anchor: "screen",
    rect: { x: 48, y: 36, w: 96, h: 96 },
    image: "logo.png",
    style: { strokeWidth: 0 },
  };
  const first = m.weekly.t - 1.2 - 0.5;
  const g = m.growth.box;
  const steps = [
    {
      id: "overview",
      source: "rec",
      segments: [{ in: 0.5, out: round(m.weekly.t - 1.2) }],
      fadeIn: 0.6,
      caption: { text: TEXT.demoOverview },
      speech: {},
      zooms: [
        {
          start: 0.7,
          end: round(first - 0.3),
          hold: false,
          keys: [
            { t: 0.7, rect: frame(m.kpis.box, 860) },
            { t: round(first - 0.5), rect: frame(m.panel.box, 860) },
          ],
        },
      ],
      shapes: [
        logo,
        {
          type: "text",
          start: 0.9,
          end: round(first - 0.3),
          rect: {
            x: Math.round(g.x - 10),
            y: Math.round(g.y + g.height + 14),
            w: lang === "ja" ? 230 : 260,
            h: 44,
          },
          text: TEXT.demoGrowth,
          style: { size: 22 },
          enter: "fade",
          exit: "fade",
        },
      ],
    },
    {
      id: "switch",
      source: "rec",
      segments: [{ in: round(m.weekly.t - 1.2), out: round(m.weekly.t + 2.4) }],
      fadeOut: 0.6,
      caption: { text: TEXT.demoSwitch },
      speech: {},
      // 切り替わった後のグラフに寄って、止めて見せる
      zooms: [{ start: 2.2, end: 3.6, keys: [{ t: 2.2, rect: frame(m.panel.box, 900) }] }],
      shapes: [logo],
      pointers: [clickAt(m.weekly.box, 1.1)],
    },
  ];
  const project = writeProject("use-demo", steps, { source: "use-demo-src.mp4" });
  exportVideo(project, "use-demo", 1.5);
  return project;
}

// 例 3 資料の解説: 画像のステップ・蛍光ペン・矢印
async function makeSlides() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto(sampleUrl("sample-slides.html"));
  const keys = {};
  for (const n of [1, 2]) {
    const slide = page.locator(`#slide${n}`);
    await slide.screenshot({ path: path.join(work, `slide${n}.png`) });
    const s = await slide.boundingBox();
    const k = await page.locator(`#key${n}`).boundingBox();
    keys[n] = { x: k.x - s.x, y: k.y - s.y, width: k.width, height: k.height };
  }
  await browser.close();
  const k1 = keys[1];
  const k2 = center(keys[2]);
  const steps = [
    {
      id: "slide1",
      source: "s1",
      segments: [{ in: 0, out: 4.5 }],
      fadeIn: 0.5,
      caption: { text: TEXT.slides1 },
      speech: {},
      pointers: [
        {
          mode: "line",
          path: [
            { t: 0.9, x: Math.round(k1.x), y: Math.round(k1.y + k1.height * 0.55) },
            { t: 2.1, x: Math.round(k1.x + k1.width), y: Math.round(k1.y + k1.height * 0.55) },
          ],
          style: { preset: "highlighter" },
        },
      ],
    },
    {
      id: "slide2",
      source: "s2",
      segments: [{ in: 0, out: 4.5 }],
      fadeOut: 0.5,
      caption: { text: TEXT.slides2 },
      speech: {},
      shapes: [
        {
          type: "arrow",
          start: 0.8,
          from: { x: k2.x, y: Math.round(keys[2].y + keys[2].height + 150) },
          to: { x: k2.x, y: Math.round(keys[2].y + keys[2].height + 14) },
          enter: "fade",
        },
      ],
    },
  ];
  const sources = [
    { id: "s1", path: "slide1.png" },
    { id: "s2", path: "slide2.png" },
  ];
  const project = writeProject("use-slides", steps, { sources });
  exportVideo(project, "use-slides", 2.4);
  return project;
}

// LP の地(#1e1f22)になじむ、青の暗いグラデーション
const background = { gradient: { angle: 160, colors: ["#2F4F8F", "#1B2740", "#141A28"] } };

// 使い方の動画の読み上げは Azure AI Speech。アプリの設定で有効にしていなければ、OS 標準の声で代わりに読む
function howtoSpeech() {
  return {
    engine: process.env.LP_SPEECH_ENGINE || "azure",
    voice: process.env.LP_SPEECH_VOICE || TEXT.voice,
  };
}

// 音声なしで載せる動画は、読み上げを外して書き出す(読み上げのエンジンを呼ばない)。
// 読み上げがあったときと同じくらいの長さにするため、読み上げの長さを文字数から見積もり、映像より長ければ
// 最後の画面を止める(holds)。係数は、Azure の声(ja-JP-NanamiNeural / en-US-JennyNeural)で読んだときの
// ステップの長さ(2026-11-28)に合わせた。誤差は日本語で 0.4 秒、英語で 0.3 秒ほど。
// 日本語: 漢字は 2 字、かなと英数字は 1 字、括弧・句読点・小さいかなは 0 字として数え、1 字 0.195 秒。英語: 1 文字 0.08 秒
const SPEECH_OFFSET = 1; // 読み上げの始まり(src/core/defaults.ts の DEFAULT_SPEECH_START_OFFSET)
function estimateSpeech(text) {
  if (lang === "en") return text.length * 0.08;
  let n = 0;
  for (const ch of text) {
    if (/[\u4e00-\u9fff]/.test(ch)) n += 2;
    else if (!/[「」()()、。,.ゃゅょャュョァィゥェォ\s]/.test(ch)) n += 1;
  }
  return n * 0.195;
}
// ステップの映像と保持の長さ(src/core/timeline.ts の baseDuration と同じ計算)
function baseLength(step) {
  const video = step.segments.reduce((a, g) => a + (g.out - g.in), 0) / (step.speed ?? 1);
  let held = (step.holds ?? []).reduce((a, h) => a + h.duration, 0);
  for (const z of step.zooms ?? []) {
    const h = z.hold ?? true;
    if (h === "transition") {
      const tr = z.transition ?? 0.8;
      held += z.start - Math.max(0, z.start - tr) + tr;
    } else if (h) held += Math.max(0, z.end - z.start);
  }
  return video + held;
}
function muteStep(step) {
  if (!step.speech) return step;
  const { speech, ...rest } = step;
  const pieces = Array.isArray(speech) ? speech : [speech];
  const text = pieces.map((p) => p.text ?? step.caption?.text ?? "").join("");
  // 止める時刻は映像の終わりを超えないよう切り捨てる(四捨五入すると終わりの後になり、検証で落ちる)
  const at = Math.floor(baseLength(rest) * 100) / 100;
  const extra = round(SPEECH_OFFSET + estimateSpeech(text) - at);
  if (extra <= 0.05) return rest;
  return { ...rest, holds: [...(rest.holds ?? []), { at, duration: extra }] };
}

// tile: 「付けられるもの」の小さな動画用。出力を小さくし、余白をなくして、テロップとポインターを大きめにする

function writeProject(
  name,
  steps,
  { source = "sample-app.mp4", sources, dir = work, speech, tile = false } = {},
) {
  // Windows では既定のフォント(Yu Gothic UI)。ほかの OS ではそのフォントがないので指定する
  const font = process.platform === "win32" ? {} : { font: "Noto Sans JP" };
  const caption = { ...font, ...(tile ? { size: 84, background: "#000000B3" } : {}) };
  const styles = {
    ...(Object.keys(caption).length ? { caption } : {}),
    ...(tile ? { pointer: { size: 110 } } : {}),
  };
  const project = {
    format: "stepcut.project",
    version: 1,
    // 使い方の動画は音声付きで載せるので、字幕(SRT)も書き出す
    output: tile
      ? { width: 640, height: 360, fps: 30, quality: "high" }
      : { width: W, height: H, fps: 30, quality: "high", ...(speech !== undefined ? { srt: true } : {}) },
    layout: tile
      ? { background, margin: { top: 0, right: 0, bottom: 0, left: 0 }, shadow: false }
      : { background },
    ...(Object.keys(styles).length ? { styles } : {}),
    ...(speech ? { speech } : {}),
    sources: sources ?? [{ id: "rec", path: source }],
    // 音声なしで載せる動画(speech を渡さないもの)は、読み上げを外して長さを見積もりで保つ
    steps: speech ? steps : steps.map(muteStep),
  };
  const file = path.join(dir, `${name}.stepcut.json`);
  fs.writeFileSync(file, `${JSON.stringify(project, null, 2)}\n`);
  return file;
}

// ---- 「付けられるもの」の小さな動画 8 本。同じ場面に、1 種類ずつ付ける ----
function makeKinds(m) {
  fs.copyFileSync(path.join(root, "build/icon.png"), path.join(work, "logo.png"));
  const row = m.row.box;
  const mail = center(m.mail.box);
  const label = m.label.box;
  // 「メール通知」の行のあたりを、録画と同じ縦横比で切り出す範囲
  const vw = Math.round(row.width + 90);
  const vh = Math.round((vw * H) / W);
  const view = {
    x: Math.round(row.x - 45),
    y: Math.max(0, Math.round(row.y + row.height / 2 - vh * 0.38)),
    w: vw,
    h: vh,
  };
  const dur = 3.2;
  // 押す前の止まった場面。click を付けると、押す瞬間を含む場面にする
  const base = (click) => ({
    source: "rec",
    segments: [
      {
        in: round(click ? m.mail.t - 2.4 : m.mail.t - dur - 0.3),
        out: round(click ? m.mail.t + 0.8 : m.mail.t - 0.3),
      },
    ],
  });
  // 最初から view に寄ったままにする(動きなし)
  const fixed = [{ start: 0, end: dur, hold: false, transition: 0, keys: [{ t: 0, rect: view }] }];
  const kinds = {
    caption: { ...base(), zooms: fixed, caption: { text: TEXT.heroMail, start: 0.5 } },
    zoom: {
      ...base(),
      zooms: [
        {
          start: 1.1,
          end: dur - 0.5,
          hold: false,
          keys: [
            { t: 1.1, rect: { x: Math.round(mail.x - 330), y: Math.round(mail.y - 110), w: 400, h: 225 } },
          ],
        },
      ],
    },
    pointer: {
      ...base(true),
      zooms: fixed,
      pointers: [
        {
          mode: "line",
          path: [
            { t: 0.6, x: mail.x - 260, y: mail.y + 120 },
            { t: 2.3, x: mail.x, y: mail.y },
          ],
          click: true,
          enter: "fade",
        },
      ],
    },
    pen: {
      ...base(),
      zooms: fixed,
      pointers: [
        {
          mode: "line",
          path: [
            { t: 0.6, x: Math.round(label.x), y: Math.round(label.y + label.height * 0.55) },
            { t: 2, x: Math.round(label.x + label.width), y: Math.round(label.y + label.height * 0.55) },
          ],
          style: { preset: "highlighter" },
        },
      ],
    },
    rect: {
      ...base(),
      zooms: fixed,
      shapes: [{ type: "rect", start: 0.6, rect: pad(row, 8), enter: "flash" }],
    },
    arrow: {
      ...base(),
      zooms: fixed,
      shapes: [
        {
          type: "arrow",
          start: 0.6,
          from: { x: mail.x - 260, y: mail.y },
          to: { x: Math.round(m.mail.box.x - 14), y: mail.y },
          enter: "fade",
        },
      ],
    },
    text: {
      ...base(),
      zooms: fixed,
      shapes: [
        {
          type: "text",
          start: 0.6,
          rect: { x: Math.round(row.x + 16), y: Math.round(m.save.box.y - 6), w: 300, h: 56 },
          text: TEXT.kindText,
          style: { size: 28 },
          enter: "fade",
        },
      ],
    },
    image: {
      ...base(),
      zooms: fixed,
      shapes: [
        {
          type: "rect",
          start: 0.6,
          rect: { x: Math.round(row.x + 16), y: Math.round(m.save.box.y - 20), w: 90, h: 90 },
          image: "logo.png",
          style: { strokeWidth: 0 },
          enter: "fade",
        },
      ],
    },
  };
  for (const [name, step] of Object.entries(kinds)) {
    exportVideo(writeProject(`kind-${name}`, [{ id: name, ...step }], { tile: true }), `kind-${name}`, 2.6);
  }
}

// 動画に、聞こえる音が入っているか(音声の流れがない・ずっと無音なら false)。音量を測って決める
function hasSound(file) {
  if (!fs.existsSync(file)) return false;
  const r = spawnSync("ffmpeg", [
    "-hide_banner",
    "-i",
    file,
    "-vn",
    "-af",
    "volumedetect",
    "-f",
    "null",
    "-",
  ]);
  const m = /max_volume: (-?[\d.]+|-inf) dB/.exec(String(r.stderr));
  return !!m && m[1] !== "-inf" && Number(m[1]) > -70;
}

// 3. 書き出して、Web 用に詰め直す(1 秒ごとにキーフレーム、先頭にメタデータ)。1 コマを poster にする。
// 音声は、audio を指定した動画だけ残す。読み上げが無音で代替されたとき(読み上げに対応していない OS)は残さず、
// すでに音声付きの動画が置いてあれば上書きしない(Windows で作った音声付きを、無音のもので消さないため)
function exportVideo(project, name, posterAt, { audio = false } = {}) {
  const raw = path.join(work, `${name}-raw.mp4`);
  const r = cli("export", project, "--out", raw);
  if (!fs.existsSync(raw)) throw new Error(`書き出しに失敗: ${name} ${JSON.stringify(r)}`);
  const warnings = r.warnings || [];
  const out = path.join(outDir, `${name}.mp4`);
  const silent = !hasSound(raw);
  // CI では、どの動画でも OS 標準の声で代わりに読んだら止める(声の違いでステップの長さが変わるため)
  if (
    process.argv.includes("--require-narration") &&
    warnings.some((w) => w.includes("Used the OS voice instead"))
  )
    throw new Error(`${name}.mp4 が OS 標準の声で代わりに読まれました: ${JSON.stringify(warnings)}`);
  if (audio && process.argv.includes("--require-narration")) {
    // CLI の警告は英語に固定。Azure で読むと規約の知らせが出て、代替すると「Used the OS voice instead」が出る
    const azure = warnings.some((w) => w.includes("Azure AI Speech voices"));
    const fallback = warnings.filter((w) => w.includes("Used the OS voice instead"));
    if (silent || !azure || fallback.length)
      throw new Error(
        `${name}.mp4 が Azure AI Speech で読まれていません(${silent ? "無音" : "音声あり"}): ${JSON.stringify(warnings)}`,
      );
  }
  if (audio && silent && hasSound(out) && !process.argv.includes("--overwrite-narrated")) {
    console.log(
      `${name}.mp4 は音声付きのものが置いてあるので、無音のもので上書きしません(--overwrite-narrated で上書き)`,
    );
    return;
  }
  const sound = audio && !silent ? ["-c:a", "aac", "-b:a", "96k"] : ["-an"];
  const video = ["-c:v", "libx264", "-preset", "slow", "-crf", "27", "-g", "30", "-pix_fmt", "yuv420p"];
  ffmpeg("-i", raw, ...sound, ...video, "-movflags", "+faststart", out);
  const frame = `select='eq(n\\,${Math.round(posterAt * 30)})'`;
  ffmpeg("-i", raw, "-vf", frame, "-frames:v", "1", "-q:v", "4", path.join(outDir, `${name}.jpg`));
  // 字幕(SRT)があれば、ブラウザーで出せる WebVTT にする
  const srt = raw.replace(/\.mp4$/, ".srt");
  if (fs.existsSync(srt)) ffmpeg("-i", srt, path.join(outDir, `${name}.vtt`));
  // 確かめる用に、場面を等間隔で並べた一覧を作る(スキル lp-media の Phase 2 で見る)
  const [cols, rows] = name === "howto" ? [4, 4] : [4, 2];
  const every = Math.max(1, Math.floor((r.frames || 300) / (cols * rows)));
  const tiles = `select='not(mod(n\\,${every}))',scale=480:-1,tile=${cols}x${rows}`;
  fs.mkdirSync(path.join(work, "sheets"), { recursive: true });
  ffmpeg("-i", raw, "-vf", tiles, "-frames:v", "1", path.join(work, "sheets", `${name}.png`));
  const kb = Math.round(fs.statSync(out).size / 1024);
  console.log(
    `${name}.mp4`,
    `${kb} KB`,
    audio ? (silent ? "(音声なし)" : "(音声あり)") : "",
    ...warnings.map((w) => `\n  警告: ${w}`),
  );
}

// LP_APP_ENGINES=default(CI 用): CLI が読むふだんの設定フォルダーから、読み上げエンジンの設定(暗号化した鍵を含む)を
// 作業用の設定フォルダーに写す。画面のプレビューでも CLI と同じエンジン(Azure)で読むため。
// 暗号化の鍵(Local State)も写す。同じユーザーなので、写した先でも鍵を解ける
function appEngines() {
  if (process.env.LP_APP_ENGINES !== "default") return {};
  const base =
    process.platform === "win32"
      ? process.env.APPDATA
      : process.platform === "darwin"
        ? path.join(os.homedir(), "Library", "Application Support")
        : process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  const from = path.join(base, require(path.join(root, "package.json")).productName);
  const cur = JSON.parse(fs.readFileSync(path.join(from, "settings.json"), "utf8"));
  return { from, engines: cur.engines, secrets: cur.secrets };
}

// StepCut を起動する。アプリの設定は作業用のフォルダーに置き、画面の言語は --lang のものにする
async function launchApp(name, size, args, video) {
  const userData = path.join(work, `user-data-${name}`);
  fs.mkdirSync(userData, { recursive: true });
  const { from, ...engines } = appEngines();
  if (from) fs.copyFileSync(path.join(from, "Local State"), path.join(userData, "Local State"));
  fs.writeFileSync(path.join(userData, "settings.json"), JSON.stringify({ language: lang, ...engines }));
  const app = await electron.launch({
    executablePath: electronBin,
    args: [root, ...sandboxArgs, `--user-data-dir=${userData}`, ...args],
    cwd: root,
    ...(video ? { recordVideo: { dir: path.join(work, "app-video"), size } } : {}),
  });
  const page = await app.firstWindow();
  await page.setViewportSize(size);
  return { app, page };
}

// 閉じるときの「保存していない変更」の確認には「破棄して閉じる」で答える(録画を最後まで書き終えるため、止めずに閉じる)
async function closeApp(app) {
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1;
  });
  await app.close();
}

// 4. StepCut でプロジェクトを開いた画面を撮る。select で、選んでおくもの(ステップやタイムラインの要素)を押す
async function screenshotApp(project, name, select) {
  const { app, page } = await launchApp(`shot-${name}`, { width: 1360, height: 800 }, [project]);
  await page.waitForSelector(".rail-thumb");
  // 読み上げのあるプロジェクトは、音声ができて長さが決まるまで待つ(タイムラインの読み上げの帯が pending でなくなる)
  if (JSON.parse(fs.readFileSync(project, "utf8")).speech) {
    await page.waitForSelector(".tl-bar.speech");
    await page
      .waitForFunction(() => !document.querySelector(".tl-bar.speech.pending"), null, { timeout: 60000 })
      .catch(() => {
        throw new Error(`${name}.png: 読み上げの音声ができません`);
      });
  }
  await page.waitForTimeout(2500);
  await select(page);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(outDir, `${name}.png`) });
  console.log(`${name}.png`);
  await closeApp(app);
}
// ステップ step(0 始まり)を選び、そのステップにあるタイムラインの要素(テロップ・ズーム・オブジェクト)を押す
const selectBar = (step, kind) => async (page) => {
  await page.locator(".rail-thumb").nth(step).click();
  await page.waitForTimeout(400);
  const clip = await page.locator(".tl-clip").nth(step).boundingBox();
  const bars = page.locator(`.tl-bar.${kind}`);
  for (let i = 0; i < (await bars.count()); i++) {
    const b = await bars.nth(i).boundingBox();
    if (b && b.x >= clip.x - 2 && b.x < clip.x + clip.width) {
      await bars.nth(i).scrollIntoViewIfNeeded();
      await bars.nth(i).click();
      break;
    }
  }
  // ステップの先頭はフェードで暗いことがあるので、ステップの中ほどへ再生位置を動かして撮る。
  // 矢印キーは、ズームの枠を選んでいると枠を動かすので使わない(目盛りを押す)
  const ruler = await page.locator(".tl-ruler").boundingBox();
  await page.mouse.click(clip.x + clip.width * 0.45, ruler.y + ruler.height / 2);
};

// 5. StepCut を操作するところを録画する。
// 録画を入れる → 切る → プレビューの上でテロップを書く → ズームの範囲を囲む → 再生して確かめる → 四角を置く → 書き出す
const APP = { width: 1280, height: 760 };
async function recordHowto(sample) {
  // LP_APP_ENGINES=default(CI)なら、使い方の動画と同じエンジンにした空のプロジェクトを開いて始める。
  // 新しいプロジェクトは OS 標準の声で読み、ランナーには日本語の OS 標準の声がないので、画面の書き出しが止まる
  const start = [];
  if (process.env.LP_APP_ENGINES === "default") {
    const empty = path.join(work, "howto-demo.stepcut.json");
    const project = { format: "stepcut.project", version: 1, speech: howtoSpeech(), sources: [], steps: [] };
    fs.writeFileSync(empty, `${JSON.stringify(project, null, 2)}\n`);
    start.push(empty);
  }
  const { app, page } = await launchApp("howto", APP, start, true);
  const t0 = Date.now();
  const now = () => (Date.now() - t0) / 1000;
  const marks = {};
  const mark = async (name, locator) => {
    marks[name] = { t: now(), box: locator ? await locator.boundingBox() : null };
  };
  // ゆっくりドラッグする(動画で動きが見えるように)
  const slowDrag = async (from, to) => {
    await page.mouse.move(from.x, from.y);
    await sleep(300);
    await page.mouse.down();
    for (let i = 1; i <= 24; i++) {
      await page.mouse.move(from.x + ((to.x - from.x) * i) / 24, from.y + ((to.y - from.y) * i) / 24);
      await sleep(40);
    }
    await sleep(300);
    await page.mouse.up();
  };
  const addBar = (name, opts) => page.locator(".preview-add").getByRole("button", { name, ...opts });
  const thumb = (i) => page.locator(".rail-thumb").nth(i);
  await app.evaluate(
    ({ dialog }, p) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
    },
    path.join(work, "sample-app.mp4"),
  );
  await app.evaluate(
    ({ dialog }, p) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: p });
    },
    path.join(work, "howto-inner.mp4"),
  );

  // 録画を入れる
  const add = page.locator(".preview-empty-add");
  await add.waitFor();
  await sleep(2000);
  await mark("add", add);
  await add.click();
  await page.waitForSelector(".rail-thumb");
  await sleep(2500);

  // ステップに切る: 1 秒ずつ進めて、区切りで分割(S)。区切りは例の画面で押した時刻の間
  await page.locator(".tl-bar.caption").first().click();
  await page.keyboard.press("Home");
  await sleep(600);
  await mark("split", page.locator(".timeline"));
  const cuts = [Math.round(sample.settings.t + 2), Math.round(sample.mail.t + 2)];
  let at = 0;
  for (const cutAt of cuts) {
    for (; at < cutAt; at++) {
      await page.keyboard.press("ArrowRight");
      await sleep(250);
    }
    await sleep(400);
    await page.keyboard.press("s");
    await sleep(900);
  }
  await sleep(600);

  // テロップを書く: プレビューの上で入力する。右の設定にも同じ文が入る
  await thumb(0).click();
  await sleep(700);
  await addBar(TEXT.uiCaption, { exact: true }).click();
  const input = page.locator(".caption-input");
  await input.waitFor();
  await mark("caption", input);
  await sleep(500);
  await page.keyboard.type(TEXT.heroOpen, { delay: 120 });
  // 右の設定のテロップの欄(使い方の動画で、ズームの枠をここへ移す)
  marks.panelText = { box: await page.locator(".panel textarea").first().boundingBox() };
  // 読み上げ(2 文)が終わるまで、この画面のまま待つ
  await sleep(Math.max(1600, (marks.caption.t + 8.5 - now()) * 1000));
  await page.keyboard.press("Escape");
  await sleep(800);

  // ズーム: ステップ 2 の少し先で足し、プレビューの上で範囲を囲む
  await thumb(1).click();
  await sleep(500);
  await page.keyboard.press("ArrowRight");
  await sleep(600);
  await mark("zoom", addBar(TEXT.uiZoom, { exact: true }));
  await addBar(TEXT.uiZoom, { exact: true }).click();
  await sleep(1000);
  const layer = await page.locator(".draw-layer").boundingBox();
  // 録画の点(ピクセル)を、プレビュー上の位置に直す。プレビューの枠は出力の画面全体で、
  // 録画はその中の余白(既定は上 4%・下 20%・左右 2.25%)の内側に、縦横比を保って収まっている
  const fit = Math.min((layer.width * 0.955) / W, (layer.height * 0.76) / H);
  const origin = {
    x: layer.x + layer.width * 0.0225 + (layer.width * 0.955 - W * fit) / 2,
    y: layer.y + layer.height * 0.04 + (layer.height * 0.76 - H * fit) / 2,
  };
  const inLayer = (x, y) => ({ x: origin.x + x * fit, y: origin.y + y * fit });
  const row = sample.row.box;
  await slowDrag(inLayer(row.x - 30, row.y - 50), inLayer(row.x + row.width + 30, row.y + row.height + 110));
  await sleep(1300);
  await page.keyboard.press("Escape");
  await sleep(500);

  // 再生して、ズームをプレビューで確かめる。再生位置はズームの頭(ステップの 1 秒目)にあるので、
  // ステップの頭へ 1 秒戻し、全体からズームインするところから映す
  await thumb(1).click();
  await sleep(400);
  await page.keyboard.press("ArrowLeft");
  await sleep(700);
  const play = page.locator(".transport button.play");
  await mark("play", play);
  await play.click();
  await sleep(4300);
  await play.click();
  await sleep(700);

  // オブジェクト: ステップ 3 に四角を足し、「保存」の上へ動かす
  await thumb(2).click();
  await sleep(700);
  await mark("object", addBar(TEXT.uiBox, { exact: true }));
  await addBar(TEXT.uiBox, { exact: true }).click();
  await sleep(900);
  const outline = await page.locator(".object-layer .box-outline").boundingBox();
  const save = center(sample.save.box);
  await slowDrag(center(outline), inLayer(save.x, save.y));
  await sleep(1200);
  await page.keyboard.press("Escape");
  await sleep(600);

  // 書き出す
  const exportButton = page.locator(".tb-btn.primary");
  await mark("export", exportButton);
  await exportButton.click();
  await sleep(1500);
  await page
    .waitForFunction(
      (label) => (document.querySelector(".tb-btn.primary")?.textContent ?? "") === label,
      TEXT.uiExport,
      {
        timeout: 180000,
      },
    )
    .catch(() => {});
  await sleep(2500);
  // 画面の書き出しが失敗していたら止める(エラーの帯が映った動画を作らない)
  const failed = page.locator(".banner.error");
  if (await failed.count()) throw new Error(`画面の書き出しが失敗: ${await failed.first().textContent()}`);
  await mark("end");
  const video = page.video();
  await closeApp(app);
  const webm = await video.path();
  const mp4 = path.join(howtoDir, "stepcut-app.mp4");
  ffmpeg("-i", webm, "-r", "30", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", "-an", mp4);
  return marks;
}

// その録画を「使い方」の動画にする。ステップの区切りは、操作した時刻から決める。
// テロップは画面に出す短い文、speech は読み上げる文(書かなければテロップを読む)
function buildHowtoSteps(m, resultDuration) {
  const click = (box, t) => {
    const to = center(box);
    return {
      mode: "line",
      path: [
        { t: Math.max(0.1, t - 0.9), x: to.x - 90, y: to.y + 110 },
        { t, x: to.x, y: to.y },
      ],
      click: true,
      enter: "fade",
    };
  };
  const step = (id, from, to, text, rest = {}) => ({
    id,
    source: "rec",
    segments: [{ in: round(from), out: round(to) }],
    caption: { text },
    speech: {},
    ...rest,
  });
  // box を真ん中にした幅 w の枠(縦横比は録画と同じ)。録画の外へははみ出さない
  const around = (box, w) => {
    const h = Math.round((w * APP.height) / APP.width);
    const c = center(box);
    const x = Math.min(Math.max(0, c.x - w / 2), APP.width - w);
    const y = Math.min(Math.max(0, c.y - h / 2), APP.height - h);
    return { x: Math.round(x), y: Math.round(y), w, h };
  };
  // 見せたい所へ寄る(映像は止めない)。ステップの終わりの少し前まで
  const zoom = (rect, from, to) => [
    { start: 0.4, end: round(to - from - 0.6), hold: false, keys: [{ t: 0.4, rect }] },
  ];
  const exportEnd = m.end.t - 2.3;
  const cut = {
    split: [m.split.t - 0.3, m.caption.t - 1.9],
    caption: [m.caption.t - 1, m.zoom.t - 1.4],
    zoom: [m.zoom.t - 0.6, m.play.t - 0.9],
  };
  return [
    step("add", m.add.t - 1.5, m.add.t + 2.5, TEXT.howtoAdd, {
      speech: { text: TEXT.howtoAddSpeech },
      pointers: [click(m.add.box, 1.4)],
    }),
    step("split", ...cut.split, TEXT.howtoSplit, {
      zooms: zoom({ x: 120, y: 250, w: 860, h: 510 }, ...cut.split),
    }),
    step("caption", ...cut.caption, TEXT.howtoCaption, {
      speech: { text: TEXT.howtoCaptionSpeech },
      // プレビューのテロップの欄を真ん中に寄せてクリックを見せ、読み上げが「右の設定にも」に入るころ右の欄へ移る
      pointers: [click(m.caption.box, 1.1)],
      zooms: [
        {
          start: 0.4,
          end: round(cut.caption[1] - cut.caption[0] - 0.6),
          hold: false,
          keys: [
            { t: 0.4, rect: around(m.caption.box, 700) },
            { t: TEXT.howtoCaptionPanelAt, rect: around(m.caption.box, 700) },
            { t: round(TEXT.howtoCaptionPanelAt + 0.8), rect: around(m.panelText.box, 640) },
          ],
        },
      ],
    }),
    step("zoom", ...cut.zoom, TEXT.howtoZoom, { pointers: [click(m.zoom.box, 0.5)] }),
    step("play", m.play.t - 0.6, m.object.t - 1, TEXT.howtoPlay),
    step("object", m.object.t - 0.6, m.export.t - 0.6, TEXT.howtoObject, {
      pointers: [click(m.object.box, 0.5)],
    }),
    step("export", m.export.t - 1.2, m.export.t + 2, TEXT.howtoExport, {
      speech: { text: TEXT.howtoExportSpeech },
      pointers: [click(m.export.box, 1.1)],
    }),
    step("wait", m.export.t + 2, exportEnd, TEXT.howtoWait, {
      speed: 8,
      speech: { text: TEXT.howtoWaitSpeech },
    }),
    step("done", exportEnd, m.end.t - 0.2, TEXT.howtoDone, { speech: { text: TEXT.howtoDoneSpeech } }),
    // 書き出した動画そのものを最後に流し、仕上がりを見せる(その動画の音声は消し、こちらの読み上げだけにする)
    ...(resultDuration
      ? [
          {
            ...step("result", 0, resultDuration - 0.05, TEXT.howtoResult, {
              speech: { text: TEXT.howtoResultSpeech },
            }),
            source: "result",
            audio: { source: { enabled: false } },
            fadeIn: 0.4,
            fadeOut: 0.8,
          },
        ]
      : []),
  ];
}

// 使い方の動画を書き出す。プロジェクトは test-output/lp-howto/ にあり、手で直してから --howto-export で書き出し直せる
function exportHowto() {
  const project = path.join(howtoDir, "howto.stepcut.json");
  const check = cli("validate", project);
  if (check.ok === false) throw new Error(`検証エラー: ${JSON.stringify(check)}`);
  exportVideo(project, "howto", 1.5, { audio: true });
  console.log(`使い方の動画のプロジェクト: ${path.relative(root, project)}`);
}

// 編集画面の画像(「機能を絞っています」の 1 枚)。プロジェクトは test-output/lp-media/ にあるものを開く。
// 読み上げの欄も見せるので、ヒーローと同じステップに読み上げを残したプロジェクト(app/ に置く)を開く
async function screenshots() {
  const project = path.join(work, "app", "notification-settings.stepcut.json");
  await screenshotApp(project, "app", selectBar(1, "caption"));
}

(async () => {
  if (process.argv.includes("--screens")) {
    await screenshots();
    process.exit(0);
  }
  if (howtoOnly) {
    exportHowto();
    process.exit(0);
  }
  const marks = await record();
  const steps = buildSteps(marks);
  const all = writeProject("notification-settings", steps);
  // 編集画面の画像用。読み上げを外さない(使い方の動画と同じ声。CI では Azure で、短い文 3 つ分を読む)。
  // 画面のタイトルに名前が出るので、別のフォルダーに同じ名前で置く(録画も写す)
  const appDir = path.join(work, "app");
  fs.mkdirSync(appDir, { recursive: true });
  fs.copyFileSync(path.join(work, "sample-app.mp4"), path.join(appDir, "sample-app.mp4"));
  writeProject("notification-settings", steps, { dir: appDir, speech: howtoSpeech() });
  const check = cli("validate", all);
  if (check.ok === false) throw new Error(`検証エラー: ${JSON.stringify(check)}`);
  exportVideo(all, "hero", 1.2);
  makeKinds(marks);
  await makeProcedure();
  await makeDemo();
  await makeSlides();
  await screenshots();
  const howto = await recordHowto(marks);
  // 手で直したプロジェクトが残っていれば、上書きする前に写しを取る
  const project = path.join(howtoDir, "howto.stepcut.json");
  if (fs.existsSync(project))
    fs.copyFileSync(project, path.join(howtoDir, `howto.${Date.now()}.backup.json`));
  const speech = howtoSpeech();
  // アプリで書き出した動画(仕上がりとして最後に見せる)。--howto-export でも使うので、使い方のフォルダーに置く
  const inner = path.join(work, "howto-inner.mp4");
  const sources = [{ id: "rec", path: "stepcut-app.mp4" }];
  let resultDuration = 0;
  if (fs.existsSync(inner)) {
    fs.copyFileSync(inner, path.join(howtoDir, "result.mp4"));
    sources.push({ id: "result", path: "result.mp4" });
    const out = execFileSync("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "csv=p=0",
      inner,
    ]);
    resultDuration = round(Number(String(out).trim()));
  }
  writeProject("howto", buildHowtoSteps(howto, resultDuration), { sources, dir: howtoDir, speech });
  exportHowto();
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
