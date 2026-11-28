// プロジェクトファイルの保存(素材パスの書き換え)と外部変更の監視(AI-05)。
import { createHash, randomBytes } from "node:crypto";
import { type StatsListener, unwatchFile, watchFile } from "node:fs";
import { rename as fsRename, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { resolveStoredPath, toStoredPath } from "./paths";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * プロジェクトの中のファイルのパス(素材・背景の画像・図形の画像・ポインターの画像)を、
 * それぞれ fn の戻り値に置き換える。背景のプリセット(preset:)は含めない
 */
function mapStoredPaths(data: unknown, fn: (stored: string) => string): void {
  const d = data as {
    sources?: { path?: unknown }[];
    layout?: { background?: unknown };
    styles?: { pointer?: { image?: unknown } };
    steps?: { pointers?: unknown[]; shapes?: unknown[] }[];
  } | null;
  if (!d || typeof d !== "object") return;
  for (const s of Array.isArray(d.sources) ? d.sources : []) {
    if (typeof s?.path === "string") s.path = fn(s.path);
  }
  const bg = d.layout?.background as { image?: unknown } | undefined;
  if (bg && typeof bg === "object" && typeof bg.image === "string" && !bg.image.startsWith("preset:")) {
    bg.image = fn(bg.image);
  }
  const pointer = d.styles?.pointer;
  if (typeof pointer?.image === "string") pointer.image = fn(pointer.image);
  for (const st of Array.isArray(d.steps) ? d.steps : []) {
    for (const a of (Array.isArray(st?.pointers) ? st.pointers : []) as { style?: { image?: unknown } }[]) {
      if (typeof a?.style?.image === "string") a.style.image = fn(a.style.image);
    }
    for (const sh of (Array.isArray(st?.shapes) ? st.shapes : []) as { image?: unknown }[]) {
      if (typeof sh?.image === "string") sh.image = fn(sh.image);
    }
  }
}

/** プロジェクトの中のファイルのパス(書いてあるまま)。JSON として読めなければ空 */
export function storedPathsOf(text: string): string[] {
  const out: string[] = [];
  try {
    mapStoredPaths(JSON.parse(text), (p) => {
      out.push(p);
      return p;
    });
  } catch {
    return [];
  }
  return out;
}

/** 素材パスを新しい保存先基準に書き換える。JSON として読めなければそのまま返す */
export function rebaseSourcePaths(text: string, fromDir: string | null, toDir: string): string {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return text;
  }
  mapStoredPaths(data, (stored) => {
    const abs = fromDir ? resolveStoredPath(fromDir, stored) : stored;
    return path.isAbsolute(abs) ? toStoredPath(toDir, abs) : stored;
  });
  return `${JSON.stringify(data, null, 2)}\n`;
}

const RETRY_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);
const RETRY_DELAYS_MS = [50, 100, 200, 400, 800];

/**
 * 置き換え(rename)。Windows ではウイルス対策ソフトやエディターが置き換え先を一瞬つかんでいて
 * EPERM / EBUSY / EACCES になることがあるので、間隔を空けて最大 5 回やり直す
 */
export async function renameWithRetry(
  from: string,
  to: string,
  opts: {
    rename?: (from: string, to: string) => Promise<void>;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<void> {
  const doRename = opts.rename ?? fsRename;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let attempt = 0; ; attempt++) {
    try {
      await doRename(from, to);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      const delay = RETRY_DELAYS_MS[attempt];
      if (delay === undefined || !code || !RETRY_CODES.has(code)) throw err;
      await sleep(delay);
    }
  }
}

/** 書きかけのファイルを読まれないよう、一時ファイルに書いてから置き換える */
export async function writeAtomic(filePath: string, data: string | Uint8Array): Promise<void> {
  // 同じファイルへの同時の書き込みでも一時ファイルが衝突しないよう、乱数を入れる
  const tmp = `${filePath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    if (typeof data === "string") await writeFile(tmp, data, "utf8");
    else await writeFile(tmp, data);
    await renameWithRetry(tmp, filePath);
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

/**
 * 1 ファイルを監視する。エディタは別名保存→置き換えで書くことが多いので、fs.watch ではなく定期的に mtime を見る。
 * 自分で保存した内容(markSaved)と同じなら通知しない。
 */
export class ProjectWatcher {
  private file: string | null = null;
  private knownHash = "";
  private listener: StatsListener | null = null;

  constructor(private onChange: (filePath: string, text: string) => void) {}

  watch(filePath: string, text: string): void {
    this.stop();
    this.file = filePath;
    this.knownHash = hash(text);
    this.listener = async (cur, prev) => {
      if (cur.mtimeMs === prev.mtimeMs || !this.file) return;
      try {
        const next = await readFile(this.file, "utf8");
        const h = hash(next);
        if (h === this.knownHash) return;
        this.knownHash = h;
        this.onChange(this.file, next);
      } catch {
        // 置き換えの途中で一瞬消えることがある。次の変化で拾う
      }
    };
    watchFile(filePath, { interval: 500 }, this.listener);
  }

  markSaved(text: string): void {
    this.knownHash = hash(text);
  }

  stop(): void {
    if (this.file && this.listener) unwatchFile(this.file, this.listener);
    this.file = null;
    this.listener = null;
  }
}
