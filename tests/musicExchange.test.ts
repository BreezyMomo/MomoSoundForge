import { describe, it, expect, vi } from "vitest";
import { MusicExchange } from "../src/studio/musicExchange";
import { parseMusicDirection } from "../src/studio/workspace";

const active = () => true;
const brief = { requestId: "one", scene: "Village", seconds: 30 };
const args = { requestId: "one", candidates: [{}, {}, {}] };

describe("music requests while the editor is locked by a dialog", () => {
  it("exposes only the active brief and accepts a batch once without changing the editor", async () => {
    const exchange = new MusicExchange();
    await expect(exchange.handle("music_brief", {}, active)).rejects.toThrow(
      "aiMusic.closed",
    );
    const submit = vi.fn(async () => {});
    const close = exchange.offer(brief, submit);
    expect(await exchange.handle("music_brief", {}, active)).toBe(brief);
    await expect(
      exchange.handle("music_submit", { ...args, requestId: "old" }, active),
    ).rejects.toThrow("ai.stale");
    await expect(
      exchange.handle("music_submit", args, () => false),
    ).rejects.toThrow("aiMusic.closed");
    expect(submit).not.toHaveBeenCalled();
    await expect(
      exchange.handle("music_submit", args, active),
    ).resolves.toEqual({ accepted: 3, projectChanged: false });
    expect(submit).toHaveBeenCalledWith(
      { candidates: args.candidates },
      expect.any(Function),
    );
    await expect(exchange.handle("music_submit", args, active)).rejects.toThrow(
      "aiMusic.closed",
    );
    close();
  });
  it("permits correcting a malformed response before closing", async () => {
    const exchange = new MusicExchange();
    const submit = vi
      .fn(async () => {})
      .mockRejectedValueOnce(Error("aiScore.invalid"));
    const cancel = exchange.offer(brief, submit);
    await expect(exchange.handle("music_submit", args, active)).rejects.toThrow(
      "aiScore.invalid",
    );
    expect(await exchange.handle("music_brief", {}, active)).toBe(brief);
    await expect(
      exchange.handle("music_submit", args, active),
    ).resolves.toHaveProperty("accepted", 3);
    cancel();
  });
  it("prevents concurrent or late results superseding the new direction", async () => {
    const exchange = new MusicExchange();
    let resume!: () => void;
    const wait = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const apply = vi.fn();
    const cancel = exchange.offer(brief, async (_, current) => {
      await wait;
      if (current()) apply();
    });
    const first = exchange.handle("music_submit", args, active);
    await expect(exchange.handle("music_submit", args, active)).rejects.toThrow(
      "ai.stale",
    );
    const next = exchange.offer({ requestId: "two" }, async () => {});
    cancel();
    resume();
    await expect(first).rejects.toThrow("ai.stale");
    expect(apply).not.toHaveBeenCalled();
    expect(await exchange.handle("music_brief", {}, active)).toEqual({
      requestId: "two",
    });
    next();
    await expect(exchange.handle("music_brief", {}, active)).rejects.toThrow(
      "aiMusic.closed",
    );
  });
  it("restores the AI direction without storing temporary scores, credentials or model options", () => {
    const direction = {
      scene: "夜晚",
      moodId: "calm",
      variation: 0,
      source: "ai",
    };
    expect(
      parseMusicDirection({
        ...direction,
        apiKey: "example",
        baseUrl: "example",
        ...args,
      }),
    ).toEqual(direction);
  });
});
