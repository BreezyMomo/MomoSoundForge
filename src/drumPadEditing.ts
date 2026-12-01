import { uid } from './model';
import { bindInstrumentNote, type NoteSource } from './instrumentMapping';
import type { InstrumentPad } from './instruments';
import { getInstrumentPads, getPerformanceEditor } from './performanceEditors';
import type { InstrumentDefinition } from './soundDefinitions';

function withPads(d: InstrumentDefinition, pads: InstrumentPad[], includeKey?: number): InstrumentDefinition {
  const kind = d.instrument.performance?.kind ?? getPerformanceEditor(d.instrument).id;
  const range = d.instrument.keyRange;
  return { ...d, instrument: { ...d.instrument, performance: { ...d.instrument.performance, kind, pads },
    ...(range && includeKey !== undefined && { keyRange: { low: Math.min(range.low, includeKey), high: Math.max(range.high, includeKey) } }),
  } };
}

export function addDrumPad(d: InstrumentDefinition, name: string): InstrumentDefinition {
  const pads = getInstrumentPads(d.instrument);
  const used = new Set(pads.map(pad => pad.midi));
  // Prefer a new address after the existing kit; wrap only at the end of MIDI.
  const start = pads.length ? Math.max(...used) + 1 : 36;
  const midi = Array.from({ length: 128 }, (_, offset) => (start + offset) % 128).find(key => !used.has(key));
  if (midi === undefined) throw Error('instrument.padLimit');
  return withPads(d, [...pads, { id: uid(), midi, name }], midi);
}

export function renameDrumPad(d: InstrumentDefinition, id: string, name: string): InstrumentDefinition {
  const cleanName = name.trim();
  if (!cleanName || cleanName.length > 120) throw Error('instrument.padNameRequired');
  const pads = getInstrumentPads(d.instrument).map(pad => pad.id === id
    ? { id: pad.id, midi: pad.midi, name: cleanName } : pad);
  return withPads(d, pads);
}

export function removeDrumPad(d: InstrumentDefinition, id: string): InstrumentDefinition {
  const pads = getInstrumentPads(d.instrument);
  const pad = pads.find(item => item.id === id);
  if (!pad) return d;
  const next = withPads(d, pads.filter(item => item.id !== id));
  const regions = d.instrument.regions.filter(region => region.keyLow !== pad.midi);
  next.instrument.regions = regions;
  const used = new Set(regions.flatMap(region => [region.assetId, region.releaseAssetId]));
  next.assets = Object.fromEntries(Object.entries(d.assets).filter(([assetId]) => used.has(assetId)));
  return next;
}

export function bindDrumPadSource(d: InstrumentDefinition, midi: number, source: NoteSource, regionId?: string): InstrumentDefinition {
  const pads = getInstrumentPads(d.instrument);
  if (!pads.some(pad => pad.midi === midi)) throw Error('error.scopeChanged');
  const base = withPads(d, pads, midi);
  const next = bindInstrumentNote(base, midi, source, regionId);
  const region = next.instrument.regions.find(r => r.keyLow === midi && (!regionId || r.id === regionId))!;
  region.fixedPitch = true;
  region.playback = 'one-shot';
  return next;
}
