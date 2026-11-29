import { expect, it, vi } from 'vitest';
import { encodeSamples, makeProject } from '../src/model';
import { importLibraryFile } from '../src/resourceFileImport';
import { packProject, packResource } from '../src/resourcePackage';
import { resourceFromDefinition, resourceProject } from '../src/soundResources';
import { STARTER_SC_SOURCE } from '../src/supercollider/authoredSynth';
import { BASIC_SYNTH } from '../src/synthesizers';

it('opens source files as editable sounds, including code that needs fixing', async () => {
  const decode = vi.fn();
  for (const source of [STARTER_SC_SOURCE, 'SynthDef(']) {
    const resource = await importLibraryFile(new File([source], 'bell.SCD'), decode);
    expect(resource).toMatchObject({kind:'synth', payload:{scProgram:{source}}});
  }
  expect(decode).not.toHaveBeenCalled();
});

it('recognizes audio without a MIME type and keeps the decoded clip length', async () => {
  const file = new File([], 'click.WAV');
  const decode = vi.fn(async () => ({
    id:'click', name:file.name, sampleRate:48000, channels:[encodeSamples(new Float32Array(2400))],
  }));
  const resource = await importLibraryFile(file, decode);
  expect(resource.kind).toBe('recording');
  expect(decode).toHaveBeenCalledWith(file);
  expect(resourceProject(resource).inputs[0]).toMatchObject({name:'click.WAV', duration:0.05, player:{type:'sample'}});
});

it('preserves the packaged resource type and reports invalid files before opening an editor', async () => {
  const decode = vi.fn();
  const synth = resourceFromDefinition(BASIC_SYNTH);
  const sound = makeProject('Test project');
  const sourceFile = new File([Uint8Array.from(await packResource(synth))], 'sound.sfresource');
  const projectFile = new File([Uint8Array.from(await packProject(sound))], 'work.soundforge');
  expect(await importLibraryFile(sourceFile, decode)).toMatchObject({kind:'synth', name:synth.name});
  expect(await importLibraryFile(projectFile, decode)).toMatchObject({kind:'sound', name:sound.name});
  await expect(importLibraryFile(new File([], 'bad.sfresource', {type:'audio/wav'}), decode)).rejects.toThrow('resources.invalid');
  await expect(importLibraryFile(new File([], 'unknown.txt'), decode)).rejects.toThrow('resources.unsupportedFile');
  expect(decode).not.toHaveBeenCalled();
});
