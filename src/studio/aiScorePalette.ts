import { bundledEntries } from "../bundledLibrary";
import { language, t } from "../i18n";
import { remapInstrumentAssets, type Instrument } from "../instruments";
import type { Project } from "../model";
import { noteTrackDefinition, type InstrumentDefinition } from "../soundDefinitions";
import { compileAuthoredSynth } from "../supercollider/authoredSynth";
import { BASIC_SYNTH } from "../synthesizers";

type Voice = {
  instrument: Instrument;
  assets: Project["assets"];
  low: number;
  high: number;
  articulation: string;
  gain: number;
  cost: number;
};

// Only advertise pitches the four-value note tuple can play at every velocity.
// Each preset is rendered once per gain group, so expose single-group presets.
function bundledVoice(definition: InstrumentDefinition, name: string): Voice | undefined {
  const { instrument, assets } = definition;
  const { regions, soundFont, keyRange } = instrument;
  const [first] = regions;
  if (!first) return;
  const { articulation, gainDb } = first;
  if (regions.some(r => r.fixedPitch || r.playback === "one-shot" ||
    r.velocityLow !== 1 || r.velocityHigh !== 127 || r.articulation !== articulation)) return;

  if (!soundFont) {
    const program = first.synth?.scProgram;
    if (Object.keys(assets).length || regions.length !== 1 || program?.voice !== "authored-v1") return;
    const cost = Math.max(12, compileAuthoredSynth(program.source).graph.units.length);
    return { instrument: { ...instrument, name }, assets, articulation, gain: 1, cost,
      low: first.keyLow, high: first.keyHigh };
  }

  if (!keyRange || soundFont.bank === 128 || soundFont.keyMap ||
    regions.some(r => !r.soundFont || r.gainDb !== gainDb)) return;
  for (let midi = keyRange.low; midi <= keyRange.high; midi++) {
    if (!regions.some(r => r.keyLow <= midi && midi <= r.keyHigh)) return;
  }

  // A sample alias belongs to its source preset. Share PCM across tracks by
  // verified audio ID and retain even the samples only the SF2 tables reference.
  const shared: Project["assets"] = {};
  const aliases = new Map<string, string>();
  for (const asset of Object.values(assets)) {
    const ref = asset.reference;
    if (ref?.schema !== "momo.audio-reference/v1" || ref.frameLimit !== undefined) return;
    aliases.set(asset.id, ref.audioId);
    shared[ref.audioId] = { ...asset, id: ref.audioId };
  }
  const copy = structuredClone(instrument);
  copy.name = name;
  remapInstrumentAssets(copy, id => aliases.get(id)!);
  return { instrument: copy, assets: shared, articulation, gain: 1, cost: 4,
    low: keyRange.low, high: keyRange.high };
}

export async function scorePalette(signal?: AbortSignal) {
  signal?.throwIfAborted();
  const voices = new Map<string, Voice>();
  const patches = [
    ["keys", "chime", 45, 96, "triangle", 0.008, 1.35, 0.10, 4500, 0.25],
    ["pluck", "pluck", 36, 96, "triangle", 0.004, 2.85, 0.08, 2500, 0.16],
    ["pad", "soft", 36, 88, "sine", 0.078, 0.55, 0.15, 1250, 0.12],
    ["bass", "warm", 24, 64, "sine", 0.012, 0.95, 0.09, 850, 0.55],
  ] as const;
  for (const [id, label, low, high, wave, attack, decay, release, cutoff, drive] of patches) {
    const { instrument, assets } = noteTrackDefinition({
      ...BASIC_SYNTH, id, name: t("moodScore." + label),
      defaults: { ...BASIC_SYNTH.defaults, wave, attack, decay, release, cutoff, drive },
    });
    instrument.id = id;
    instrument.keyRange = { low, high };
    const [region] = instrument.regions;
    Object.assign(region, { id, keyLow: low, keyHigh: high, releaseSeconds: release });
    voices.set(id, { instrument, assets, low, high, articulation: region.articulation,
      gain: id === "pad" ? 0.16 : 0.28, cost: 4 });
  }

  // Open validated definitions only. The normal sample loader fetches PCM when
  // the user auditions or saves a chosen score, never to construct a model brief.
  const english = language.interfaceLanguage() === "en";
  for (const entry of bundledEntries) {
    if (entry.kind !== "instrument" || entry.generation === "mixed") continue;
    const resource = await entry.load(english, false, { signal }).catch(() => undefined);
    signal?.throwIfAborted();
    if (resource?.kind !== "instrument") continue;
    const voice = bundledVoice(resource.payload as InstrumentDefinition, resource.name);
    if (voice) voices.set(entry.id, voice);
  }
  const instruments = Array.from(voices, ([id, { instrument, low, high }]) => ({
    id, name: instrument.name, low, high, kind: instrument.soundFont ? "soundfont" : "synth",
  } as const));
  return { instruments, resolve: (id: string) => voices.get(id) };
}
export type Palette = Awaited<ReturnType<typeof scorePalette>>;

// Preview registration alone lasts only until a reload. Use the normal full
// dependency loader for selected presets so a restored draft stays playable.
export async function cacheScoreSamples(score: { tracks: { instrument: string }[] }, signal: AbortSignal) {
  const selected = new Set(score.tracks.map(track => track.instrument));
  for (const entry of bundledEntries) {
    if (!selected.has(entry.id) || entry.kind !== "instrument" || entry.generation !== "recording") continue;
    signal.throwIfAborted();
    await entry.load(language.interfaceLanguage() === "en", true, { signal });
  }
  signal.throwIfAborted();
}
