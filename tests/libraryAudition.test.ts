import { describe, expect, it, vi } from "vitest";
import { encodeWav, renderProject } from "../src/engine";
import { applyTrial, libraryAudioCache, renderLibrarySound, trialParameters } from "../src/libraryAudition";
import { makeLayer, makeProject, SAMPLE_RATE, type Project } from "../src/model";
import { resourceFromDefinition, resourceFromProject, resourceProject } from "../src/soundResources";
import { BASIC_SYNTH } from "../src/synthesizers";

const render = async (p: Project) => renderProject(p);

describe("library sound audition and WAV", () => {
  it("retains a delayed onset, gaps and the last PCM16 echo in either channel at any project length", async () => {
    const layer = makeLayer({start:0.15, duration:0.08, pan:1, attack:0, release:0.005});
    const sound = {...makeProject("echo"), inputs:[layer], echo:0.4};
    const reference = new Int16Array(encodeWav(await render({...sound, duration:4})), 44);
    let end = reference.length;
    while (end && !reference[end-1] && !reference[end-2]) end -= 2;
    expect(end / (2 * SAMPLE_RATE)).toBeGreaterThan(1);
    for (const duration of [0.1, 12]) {
      const clip = await renderLibrarySound({...sound, duration}, render);
      const actual = new Uint8Array(encodeWav(clip), 44);
      expect(Buffer.from(actual).equals(Buffer.from(reference.buffer, 44, end * 2))).toBe(true);
    }
  });

  it("uses independent trial values and does not change the source or the composition", () => {
    const sound = resourceFromDefinition(BASIC_SYNTH);
    const original = resourceProject(sound).inputs[0].player.frequency;
    expect(resourceProject(applyTrial(sound, {frequency:555})).inputs[0].player.frequency).toBe(555);
    expect(resourceProject(sound).inputs[0].player.frequency).toBe(original);
    const project = {...makeProject("quiet"), inputs:[makeLayer()], master:0.6};
    const resource = resourceFromProject(project);
    expect(trialParameters(resource).find(p=>p.variable==="master")?.default).toBe(0.6);
    expect(resourceProject(applyTrial(resource, {master:0.3})).master).toBe(0.3);
    expect(resourceProject(resource).master).toBe(0.6);
  });

  it("shares the same render for simultaneous audition and download and permits retry", async () => {
    const get = libraryAudioCache();
    const resource = resourceFromDefinition(BASIC_SYNTH);
    const renderer = vi.fn(render).mockRejectedValueOnce(Error("unavailable"));
    await expect(get("first", resource, renderer)).rejects.toThrow("unavailable");
    const audition = get("first", resource, renderer);
    const download = get("first", resource, renderer);
    expect(await download).toBe(await audition);
    expect(renderer).toHaveBeenCalledTimes(2);
  });
});
