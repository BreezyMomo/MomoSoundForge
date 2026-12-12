import { afterEach, describe, expect, it, vi } from "vitest";
import { analyzeReference } from "../src/studio/referenceAnalysis";
import { clipAudio } from "../src/studio/referenceClips";

const rate = 12_000;
const tone = (t: number, hz: number) => Math.sin(2 * Math.PI * hz * t);
const samples = (seconds: number, sample: (t: number) => number) =>
  Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => sample(i / rate));
const analyze = (signal = new AbortController().signal) => analyzeReference(28, signal);

function decoded(...channels: Float32Array[]) {
  const download = vi.fn(async () => new Response(new Uint8Array([73, 68, 51, 4])));
  const decode = vi.fn(async () => ({
    numberOfChannels: channels.length, length: channels[0].length, sampleRate: rate,
    getChannelData: (i: number) => channels[i],
  }));
  vi.stubGlobal("fetch", download);
  vi.stubGlobal("OfflineAudioContext", class { decodeAudioData = decode; });
  return { download, decode };
}

afterEach(() => vi.unstubAllGlobals());

describe("local reference analysis", () => {
  it("only fetches the requested map clip and returns a compact summary without audio or notes", async () => {
    const { download } = decoded(samples(3, (t) => tone(t, 440)));
    const result = await analyze();
    expect(download).toHaveBeenCalledExactlyOnceWith(clipAudio(28), {
      signal: expect.any(AbortSignal), credentials: "omit", referrerPolicy: "no-referrer",
    });
    expect(Object.keys(result).sort()).toEqual([
      "durationSeconds", "tempoBpm", "tempoConfidence", "onsetsPerSecond", "spectralCentroidHz",
      "dynamicRangeDb", "tonalCenter", "mode", "tonalConfidence", "energyDbfs",
    ].sort());
    expect(result).toMatchObject({ durationSeconds: 3, tempoBpm: null, tonalCenter: null, mode: null });
    expect(result.spectralCentroidHz).toBeCloseTo(440, -1);
    expect(result.energyDbfs).toEqual([-3.01, -3.01, -3.01]);
  });

  it.each([90, 120, 144])("estimates a steady %i BPM pulse independently of pitch", async (bpm) => {
    decoded(samples(6, (t) => Math.exp(-50 * ((t * bpm / 60) % 1)) * tone(t, 600)));
    const result = await analyze();
    expect(Math.abs(result.tempoBpm! - bpm)).toBeLessThanOrEqual(1);
    expect(result.tempoConfidence).toBeGreaterThan(0.8);
    expect(result.tempoConfidence).toBeLessThanOrEqual(1);
    expect(Math.abs(result.onsetsPerSecond! - bpm / 60)).toBeLessThan(0.2);
    expect(result.mode).toBeNull();
  });

  it.each([
    { notes: [261.63, 329.63, 392], tonalCenter: "C", mode: "major" },
    { notes: [220, 261.63, 329.63], tonalCenter: "A", mode: "minor" },
  ])("identifies a clear $tonalCenter $mode tendency across the excerpt", async ({ notes, tonalCenter, mode }) => {
    decoded(samples(3, (t) => notes.reduce((sum, hz) => sum + tone(t, hz), 0) / 3));
    const result = await analyze();
    expect(result).toMatchObject({ tonalCenter, mode });
    expect(result.tonalConfidence).toBeGreaterThan(0.8);
    expect(result.tonalConfidence).toBeLessThanOrEqual(1);
    expect(result.tempoBpm).toBeNull();
  });

  it("measures relative dynamics and three RMS levels without cancelling opposite-phase channels", async () => {
    const channel = samples(3, (t) => [0.1, 1, 0.5][Math.floor(t)] * tone(t, 2400));
    decoded(channel, channel.map((v) => -v));
    const result = await analyze();
    expect(result.energyDbfs).toEqual([-23.01, -3.01, -9.03]);
    expect(result.dynamicRangeDb).toBeCloseTo(20);
    // The two abrupt gain steps add a small amount of broadband energy.
    expect(Math.abs(result.spectralCentroidHz! - 2400)).toBeLessThan(15);
  });

  it("declines to name a key or pulse for noise, silence or a very short excerpt", async () => {
    let seed = 9;
    const noise = samples(5, () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5);
    for (const channel of [noise, new Float32Array(rate), samples(0.09, (t) => tone(t, 120))]) {
      decoded(channel);
      const result = await analyze();
      expect(result).toMatchObject({
        tempoBpm: null, tempoConfidence: 0, mode: null, tonalCenter: null, tonalConfidence: 0,
      });
      expect(JSON.parse(JSON.stringify(result))).toEqual(result);
      if (channel.length === rate) expect(result).toMatchObject({
        spectralCentroidHz: null, dynamicRangeDb: null, onsetsPerSecond: null, energyDbfs: [null, null, null],
      });
    }
  });

  it("rejects invalid IDs and an already cancelled request before loading audio", async () => {
    const { download } = decoded(new Float32Array(rate));
    for (const id of [0, 12.5, NaN, 10_000]) {
      await expect(analyzeReference(id, new AbortController().signal)).rejects.toThrow();
    }
    await expect(analyze(AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    expect(download).not.toHaveBeenCalled();
  });

  it("bounds declared and actual download size before decoding", async () => {
    const { download, decode } = decoded(new Float32Array(rate));
    download.mockResolvedValueOnce(new Response("x", { headers: { "Content-Length": "900001" } }));
    await expect(analyze()).rejects.toThrow();
    download.mockResolvedValueOnce(new Response(new Uint8Array(900_001)));
    await expect(analyze()).rejects.toThrow();
    expect(decode).not.toHaveBeenCalled();
  });

  it("rejects overlong audio, excess channels and non-finite PCM", async () => {
    const small = new Float32Array(rate);
    for (const channels of [[new Float32Array(rate * 31)], [small, small, small], [Float32Array.of(NaN)]]) {
      decoded(...channels);
      await expect(analyze()).rejects.toThrow();
    }
  });

  it("cancels an unfinished download before the decoder runs", async () => {
    const { download, decode } = decoded(new Float32Array(rate));
    const controller = new AbortController();
    const cancel = vi.fn();
    download.mockResolvedValueOnce(new Response(new ReadableStream({
      pull() { setTimeout(() => controller.abort(), 0); }, cancel,
    })));
    await expect(analyze(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(cancel).toHaveBeenCalledOnce();
    expect(decode).not.toHaveBeenCalled();
  });

  it("cancels while the Web Audio decoder is still busy", async () => {
    const { decode } = decoded(new Float32Array(rate));
    const controller = new AbortController();
    decode.mockImplementationOnce(() => {
      queueMicrotask(() => controller.abort());
      return new Promise(() => {});
    });
    await expect(analyze(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});
