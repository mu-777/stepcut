import { describe, expect, it, vi } from "vitest";
import type { Project } from "../../core/schema";

// speech.ts は読み込み時に window.api を参照するため、先に差し込む
vi.stubGlobal("window", { api: {} });
const { groupSpeechErrors, requestKey, usedSpeechKeys } = await import("./speech");
// 失敗の文を比べるので、OS の言語によらず英語にする
(await import("./i18n")).setLanguage("en");

describe("groupSpeechErrors", () => {
  it("同じ文のステップを 1 つにまとめ、番号を画面の番号(1 から)にする", () => {
    expect(
      groupSpeechErrors([
        { index: 0, text: "A" },
        { index: 1, text: "B" },
        { index: 3, text: "A" },
      ]),
    ).toEqual([
      { steps: [1, 4], text: "A" },
      { steps: [2], text: "B" },
    ]);
  });
});

const project = {
  format: "stepcut.project",
  version: 1,
  sources: [{ id: "r", path: "a.mp4" }],
  steps: [
    { id: "s1", source: "r", segments: [{ in: 0, out: 1 }], caption: { text: "こんにちは" }, speech: {} },
    {
      id: "s2",
      source: "r",
      segments: [{ in: 1, out: 2 }],
      speech: [{ text: "A" }, { text: "A" }, { text: " " }],
    },
    { id: "s3", source: "r", segments: [{ in: 2, out: 3 }] },
  ],
} as unknown as Project;

describe("usedSpeechKeys", () => {
  it("読み上げが使う要求だけを重複なしで返す(空の文・読み上げなしは含めない)", () => {
    const keys = usedSpeechKeys(project, requestKey);
    expect(keys.size).toBe(2);
    expect([...keys].some((k) => k.includes("こんにちは"))).toBe(true);
    expect([...keys].some((k) => k.includes('"text":"A"'))).toBe(true);
  });

  it("文を書き換えると古い文の鍵は含まれない", () => {
    const edited = {
      ...project,
      steps: [{ ...project.steps[0], caption: { text: "さようなら" } }],
    } as unknown as Project;
    const keys = [...usedSpeechKeys(edited, requestKey)];
    expect(keys).toHaveLength(1);
    expect(keys[0]).toContain("さようなら");
  });
});

describe("SpeechStore.stepErrors", () => {
  it("読み上げを生成できなかったステップの番号と失敗の文を、ステップごとに 1 つ返す", async () => {
    const api = (window as unknown as { api: Record<string, unknown> }).api;
    api.ttsSynthesize = vi.fn(async () => {
      throw new Error("Unable to decode audio data");
    });
    const { SpeechStore } = await import("./speech");
    const store = new SpeechStore();
    const errors = await store.loadAll(project);
    expect(errors).toHaveLength(3); // 読み上げ 1 つごと(s2 は同じ文が 2 つ)
    expect(store.stepErrors(project)).toEqual([
      { index: 0, text: "Unable to decode audio data. Choose another voice, or retry" },
      { index: 1, text: "Unable to decode audio data. Choose another voice, or retry" },
    ]);
  });
});

describe("speechErrorText", () => {
  it("AppError の文は直し方を含むのでそのまま。それ以外の理由には直し方を添える", async () => {
    const { speechErrorText } = await import("./speech");
    const { AppError } = await import("../../shared/messages");
    expect(speechErrorText(new AppError("voicevoxDisabled"))).toBe(
      "VOICEVOX is turned off. Turn it on in the app settings",
    );
    expect(speechErrorText(new Error("boom"))).toBe("boom. Choose another voice, or retry");
  });
});
