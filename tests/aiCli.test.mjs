import { unpackProject } from '../src/resourcePackage';
import JSZip from 'jszip';
import { renderProject } from '../src/engine';
import { DEFAULT_EXPORT, exportWav, prepareExport } from '../src/exportAudio';
import { beforeAll, afterAll, it, expect, vi } from 'vitest';
import { build } from 'esbuild';
import { mkdtemp, mkdir, copyFile, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

let root, cli;
// These tests launch several real Node processes; allow cold starts during builds.
vi.setConfig({ testTimeout: 30000, hookTimeout: 30000 });
const exec = promisify(execFile);
const run = (...args) => exec(process.execPath, [cli, ...args], { cwd: root, timeout: 15000 });
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'soundforge-ai-test-'));
  cli = join(root, 'scripts/cli.mjs');
  await mkdir(join(root, 'assets'));
  await copyFile('skills/momo-sound-forge/assets/lesson-recipes.json', join(root, 'assets/lesson-recipes.json'));
  await build({ entryPoints: [resolve('tools/ai-cli.ts')], outfile: cli, bundle: true, platform: 'node', format: 'esm', target: 'node22', external: ['@ffmpeg/*'] });
});
afterAll(async () => { if (root && root.startsWith(join(tmpdir(), 'soundforge-ai-test-'))) await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

it('runs outside the repository, renders deterministically and refuses to overwrite', async () => {
  await run('new', '--preset', 'pickup', '--out', 'a.soundforge');
  await expect(run('new', '--out', 'a.soundforge')).rejects.toThrow();
  await run('render', '--input', 'a.soundforge', '--out', 'a.wav');
  await run('render', '--input', 'a.soundforge', '--out', 'b.wav');
  expect(await readFile(join(root, 'a.wav'))).toEqual(await readFile(join(root, 'b.wav')));
  expect(JSON.parse((await run('validate', '--input', 'a.soundforge')).stdout).valid).toBe(true);
});

it('inspects one recipe layer, analyzes and delivers standalone matched exports', async () => {
  await run('new','--recipe','reward','--out','reward.soundforge');
  await writeFile(join(root,'node.json'),JSON.stringify({path:[],id:'chime'}));
  const inspect=JSON.parse((await run('inspect-node','--input','reward.soundforge','--node','node.json')).stdout);
  expect(inspect.id).toBe('chime');
  expect(inspect.bindings.map(c=>c.id)).toContain('recipe-rise');
  const check=JSON.parse((await run('analyze','--input','reward.soundforge')).stdout);
  expect(check.leadingHz.length).toBeGreaterThan(0);
  expect(check.listeningVerified).toBe(false);
  for(const ext of ['js','wasm']) await copyFile('node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.'+ext,
    join(root,'scripts','ffmpeg-core.'+(ext==='js'?'cjs':ext)));
  for(const [format,magic] of Object.entries({wav:'RIFF',flac:'fLaC',ogg:'OggS',mp3:'ID3'})) {
    const settings={...DEFAULT_EXPORT,format,sampleRate:44100,mono:true,normalize:true,trimSilence:true,tail:0.1};
    await writeFile(join(root,'settings.json'),JSON.stringify(settings));
    await run('export','--input','reward.soundforge','--settings','settings.json','--out','reward.'+format);
    const bytes=await readFile(join(root,'reward.'+format));
    expect(bytes.toString('ascii',0,magic.length)).toEqual(magic);
    if(format==='wav') {
      const project=await unpackProject(await readFile(join(root,'reward.soundforge')));
      const expected=exportWav(prepareExport(renderProject(project),settings),true);
      expect(bytes.equals(Buffer.from(expected))).toBe(true);
    }
  }
},60000);

it('renders independent takes into one validated ZIP including both ranges, rejects bad plans', async()=>{
  await run('new','--recipe','step','--out','foot.soundforge');
  const takes=[15,85].map(weight=>({name:'Step'+weight,operations:[{op:'project',patch:{
    controlValues:{'recipe-weight':weight},loopRegion:{start:0,end:0.22,crossfade:0.02},
  }}]}));
  const plan={schema:'momo.soundforge.batch/v1',takes,bothRanges:true,settings:{prefix:'test'}};
  const batch=async(spec,out)=>{
    await writeFile(join(root,'batch.json'),JSON.stringify(spec));
    return run('batch','--input','foot.soundforge','--plan','batch.json','--out',out);
  };
  await batch(plan,'pack.zip');
  const zip=await JSZip.loadAsync(await readFile(join(root,'pack.zip')),{checkCRC32:true});
  const result=JSON.parse(await zip.file('manifest.json').async('string'));
  expect(Object.keys(zip.files)).toHaveLength(7);
  expect(result.entries.map(e=>e.name)).toEqual(['Step15','Step85']);
  for (const e of result.entries) {
    const project=await unpackProject(await zip.file(e.project).async('uint8array'));
    expect(project.name).toBe(e.name);
    expect(e.files.map(f=>f.duration)).toEqual([0.32,0.2]);
    for(const f of e.files){
      const audio=prepareExport(renderProject(project),{...DEFAULT_EXPORT,loopOnly:f.loopOnly},project.loopRegion);
      const bytes=await zip.file(f.file).async('nodebuffer');
      expect(bytes.equals(Buffer.from(exportWav(audio,false)))).toBe(true);
    }
  }
  const variant={schema:plan.schema,variants:{count:2,seed:45,preserve:['pitch','pan']},includeProject:false};
  const manifest=JSON.parse((await batch(variant,'var.zip')).stdout);
  expect(manifest.entries.map(v=>v.seed)).toEqual([46,7965]);
  expect(manifest.entries[0].project).toBeUndefined();
  for(const spec of [{...plan,schema:'bad'}, {...plan,takes:[...takes,...takes,...takes]},
    {...variant,variants:{preserve:['typo']}}, {...variant,bothRanges:true}])
    await expect(batch(spec,'rejected.zip')).rejects.toThrow();
  await expect(readFile(join(root,'rejected.zip'))).rejects.toMatchObject({code:'ENOENT'});
},60000);

it('runs the skill’s two-note example and reopens it as an editable project', async () => {
  await copyFile('skills/momo-sound-forge/assets/confirmation.json', join(root, 'assets/confirmation.json'));
  await run('new', '--name', 'Confirm', '--out', 'blank.soundforge');
  await run('edit', '--input', 'blank.soundforge', '--operations', 'assets/confirmation.json', '--out', 'confirm.soundforge');
  const work = await unpackProject(await readFile(join(root, 'confirm.soundforge')));
  expect(work.inputs).toHaveLength(2);
  expect(work.inputs.map(layer => layer.start)).toEqual([0, 0.12]);
  expect(work.inputs[1].player.frequency).toBeGreaterThan(work.inputs[0].player.frequency);
  const validation = await run('validate', '--input', 'confirm.soundforge');
  expect(JSON.parse(validation.stdout)).toMatchObject({ valid: true, duration: 0.5 });
  const preview = JSON.parse((await run('render', '--input', 'confirm.soundforge', '--out', 'confirm.wav')).stdout);
  expect(preview.peak).toBeGreaterThan(0);
  expect(preview.duration).toBeCloseTo(work.duration);
});

it('inspects timing and automation without changing the project, then uses the reported ID to edit a copy', async () => {
  const loopRegion = { start: 0.1, end: 0.9, crossfade: 0.05 };
  const automation = { gain: [{ time: 0, value: 0 }, { time: 1, value: 1 }], pan: [{ time: 0, value: 0.2 }, { time: 1, value: 0 }] };
  await run('new', '--name', 'Loop', '--out', 'loop-start.soundforge');
  await writeFile(join(root, 'setup.json'), JSON.stringify([
    { op: 'project', patch: { duration: 1, loopRegion } },
    { op: 'add', layer: { name: 'Pulse', automation } },
  ]));
  await run('edit', '--input', 'loop-start.soundforge', '--operations', 'setup.json', '--out', 'loop.soundforge');
  const original = await readFile(join(root, 'loop.soundforge'));
  const inspect = async file => JSON.parse((await run('inspect', '--input', file)).stdout);
  const { project, instrumentIssues } = await inspect('loop.soundforge');
  expect(instrumentIssues).toEqual([]);
  expect(project.loopRegion).toEqual(loopRegion);
  const [track] = project.inputs;
  expect(track.automation).toEqual(automation);
  const gain = track.automation.gain.map(point => ({ ...point, value: point.value * 0.9 }));
  await writeFile(join(root, 'quiet.json'), JSON.stringify([
    { op: 'patch', id: track.id, patch: { automation: { ...track.automation, gain } } },
  ]));
  await run('edit', '--input', 'loop.soundforge', '--operations', 'quiet.json', '--out', 'quieter.soundforge');
  const next = (await inspect('quieter.soundforge')).project;
  expect(next.inputs[0].automation).toEqual({ ...automation, gain });
  expect(next.loopRegion).toEqual(loopRegion);
  expect(await readFile(join(root, 'loop.soundforge'))).toEqual(original);
});

it('finds offline sounds by action and description, and renders a resource from its catalog ID', async () => {
  const sounds = async query => JSON.parse((await run('catalog', '--query', query)).stdout).sounds;
  const [coin] = await sounds('捡钱');
  expect(coin.name).toBe('金币拾取');
  expect((await sounds('pick up money'))[0].id).toBe(coin.id);
  const wind = await sounds('风声');
  const flyby = wind.find(e => e.names.en === 'Arrow Flyby');
  expect(flyby.controls.zh).toContain('风声');
  expect(wind[0].name).toContain('风声');
  expect(wind.indexOf(flyby)).toBeGreaterThan(0);
  expect((await sounds('金属护甲')).find(e => e.names.en === 'Blade Hit')?.description).toContain('金属护甲');
  expect(await sounds('Squeaky Axle')).toEqual([]);
  await run('fetch-resource', '--id', coin.id, '--out', 'coin.sfresource');
  await run('fetch-sound', '--id', coin.id, '--out', 'coin.soundforge');
  await copyFile('node_modules/supersonic-scsynth-core/wasm/clockwork-scsynth.wasm', join(root, 'scripts/clockwork-scsynth.wasm'));
  const preview = JSON.parse((await run('resource-render', '--input', 'coin.sfresource', '--out', 'coin.wav')).stdout);
  expect(preview.peak).toBeGreaterThan(0);
  expect(JSON.parse((await run('validate', '--input', 'coin.soundforge')).stdout).valid).toBe(true);
  await expect(run('fetch-sound', '--id', 'bundled:missing', '--out', 'missing.soundforge')).rejects.toThrow();
});

it('imports PCM with provenance and diagnoses uncovered instrument notes', async () => {
  await run('new', '--preset', 'pickup', '--out', 'source.soundforge');
  await run('render', '--input', 'source.soundforge', '--out', 'source.wav');
  const source = { provider: 'Test', url: 'https://example.org/sample', author: 'Tester', license: 'CC0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/', quality: 'original', retrievedAt: '2026-11-05T00:00:00Z' };
  await writeFile(join(root, 'metadata.json'), JSON.stringify({ name: 'Fixture', source }));
  await run('import-wav', '--audio', 'source.wav', '--metadata', 'metadata.json', '--out', 'sample.soundforge');
  const sample = await unpackProject(await readFile(join(root, 'sample.soundforge')));
  expect(Object.values(sample.assets)[0].source).toEqual(source);
  await writeFile(join(root, 'instrument.json'), JSON.stringify({ schema: 'momo.soundforge.instrument-input/v1', name: 'Test instrument', instrumentId: 'test', duration: 2, bpm: 120,
    regions: [{ file: 'source.wav', rootMidi: 60, keyLow: 60, keyHigh: 60, articulation: 'sustain', source }],
    notes: [{ id: 'n1', instrumentId: 'test', midi: 61, start: 0, duration: 1, velocity: 80, articulation: 'sustain' }] }));
  await run('instrument', '--manifest', 'instrument.json', '--out', 'instrument.soundforge');
  const result = JSON.parse((await run('validate', '--input', 'instrument.soundforge')).stdout);
  expect(result.instrumentIssues.some(i => i.noteId === 'n1')).toBe(true);
  const inspection = JSON.parse((await run('inspect', '--input', 'instrument.soundforge')).stdout);
  expect(inspection.instrumentIssues).toEqual(result.instrumentIssues);
  expect(inspection.project.inputs[0].player.score.notes[0].midi).toBe(61);
  const [metadata] = Object.values(inspection.project.assets);
  expect(metadata.frames).toBeGreaterThan(0);
  expect(metadata).not.toHaveProperty('channels');
});

it('builds every included original lesson recipe as a valid native project', async () => {
  const bank = JSON.parse(await readFile(join(root, 'assets/lesson-recipes.json'), 'utf8'));
  for (const recipe of bank.recipes) {
    await run('lesson', '--id', recipe.id, '--out', `${recipe.id}.soundforge`);
    const p = await unpackProject(await readFile(join(root, `${recipe.id}.soundforge`)));
    expect(p.inputs.length).toBe(recipe.notes.length);
  }
}, 30000);

it('packages an AI-authored algorithm outside the repository and preserves it through native projects', async () => {
  const schema=JSON.parse((await run('schema')).stdout),synth=schema.resources.synth;
  await writeFile(join(root,'custom.sfsynth'),JSON.stringify(synth));
  expect(JSON.parse((await run('resource-validate','--input','custom.sfsynth')).stdout).valid).toBe(true);
  await run('resource-pack','--input','custom.sfsynth','--out','custom.sfresource');
  await run('resource-render','--input','custom.sfresource','--out','custom-preview.wav');
  await run('resource-project','--input','custom.sfresource','--out','custom.soundforge');
  await run('render','--input','custom.soundforge','--out','custom-native.wav');
  expect(await readFile(join(root,'custom-preview.wav'))).toEqual(await readFile(join(root,'custom-native.wav')));
  const project=await unpackProject(await readFile(join(root,'custom.soundforge')));
  expect(project.inputs[0].player.synth.program.expression).toBe(synth.program.expression);
  await expect(run('resource-pack','--input','custom.sfsynth','--out','custom.sfresource')).rejects.toThrow();
  synth.program.expression='globalThis.process.exit(0)';await writeFile(join(root,'invalid.sfsynth'),JSON.stringify(synth));
  await expect(run('resource-validate','--input','invalid.sfsynth')).rejects.toThrow();
});
