import { describe, expect, it } from "vitest";
import { renderProject } from "../src/engine";
import { DEFAULT_EXPORT, exportWav, loopDurationSeconds, renderExport } from "../src/exportAudio";
import { makeComposition, makeLayer, makeProject, parseProject, projectDocument } from "../src/model";
import { barCount, projectTempo, setProjectTempo } from "../src/projectTempo";
import { packProject, unpackProject } from "../src/resourcePackage";
import { villageProject } from "../src/studio/village";
import { appendInstrumentNode } from "../src/instrumentNode";
import { definitionProject } from "../src/soundDefinitions";
import { createStarterVoice } from "../src/phraseEditing";

describe("arrangement tempo", () => {
  it("preserves the number of bars in the audible cycle, including a non-zero start and overlap", () => {
    const work = { ...villageProject(), bpm: 120, duration: 37, loopRegion: { start: 2, end: 34.25, crossfade: 0.25 } };
    for (const bpm of [110, 115, 144]) {
      const changed = setProjectTempo(work, bpm);
      expect(changed.loopRegion!.start).toBeCloseTo(240 / bpm);
      expect(barCount(loopDurationSeconds(changed.loopRegion!), bpm)).toBe(16);
      expect(setProjectTempo(changed, 120).loopRegion!.crossfade).toBeCloseTo(0.25);
    }
  });
  it("keeps beats, seeks and loop boundaries aligned across grouped tracks, save and export", async () => {
    const work = villageProject();
    const grouped = { ...work, inputs: [makeComposition(work)], loopRegion: { start: 0, end: work.duration, crossfade: 0.02 } };
    const edited = setProjectTempo(grouped, 144);
    expect(projectTempo(grouped)).toBe(72);
    expect(edited.duration).toBeCloseTo(work.duration / 2);
    expect(edited.loopRegion?.end).toBeCloseTo(edited.duration);
    expect(edited.inputs[0].duration).toBeCloseTo(edited.duration);
    expect(barCount(edited.duration, 144)).toBe(4);
    const reopened = await unpackProject(await packProject(edited));
    expect(parseProject(projectDocument(edited)).bpm).toBe(144);
    expect(reopened.bpm).toBe(144);
    for (const [i, track] of reopened.inputs[0].player.mix!.inputs.entries()) {
      expect(track.player.score?.notes).toEqual(work.inputs[i].player.score?.notes);
      expect(track.player.score?.bpm).toBe(144);
    }
    const heard = renderProject(edited, 4000);
    expect(heard.peak).toBeGreaterThan(0);
    expect(renderProject(reopened, 4000).left).toEqual(heard.left);
    const output = await renderExport(reopened, DEFAULT_EXPORT, p => Promise.resolve(renderProject(p, 4000)));
    const wav = new DataView(exportWav(output, false));
    expect(wav.getUint32(40, true) / wav.getUint32(28, true)).toBeCloseTo(edited.duration, 3);
  });
  it("retimes instrument trims and loops while keeping recorded-time layers in seconds", () => {
    const work = villageProject();
    const fx = makeLayer({name:"FX", start:1, duration:0.5});
    const instrument = { ...work.inputs[0], start:1, sourceStart:2, sourceEnd:4, duration:6, loop:true, reverse:true, speed:2 };
    const next = setProjectTempo({ ...work, inputs:[fx, instrument] }, 36);
    expect(next.inputs[0]).toBe(fx);
    expect(next.inputs[1]).toMatchObject({start:2, sourceStart:4, sourceEnd:8, duration:12, loop:true, reverse:true,speed:2});
    expect(() => parseProject(projectDocument(next))).not.toThrow();
  });
  it("sets the tempo of a new empty instrument and validates persisted tempo", () => {
    const work = setProjectTempo(makeProject("Empty"), 80);
    const track = appendInstrumentNode(work, definitionProject(createStarterVoice("flute")), "flute", work.bpm).inputs[0];
    expect(track.player.score).toMatchObject({bpm:80, notes:[]});
    expect(track.duration).toBe(6);
    expect(() => parseProject({...work, bpm:301})).toThrow();
    expect(() => setProjectTempo(work, NaN)).toThrow();
  });
});
