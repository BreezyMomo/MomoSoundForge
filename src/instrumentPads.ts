import type { Instrument, InstrumentPad } from './instruments';
import bundle from '@momo/supercollider-library/bundle.json';

// Older bundled kits describe each hit as a named, fixed-pitch SuperCollider voice.
// Read their authored assignments in place so opening one never rewrites its content ID.
const kitIds = new Set(Object.entries(bundle.labels)
  .filter(([, label]) => label.role === 'instrument' && label.family === 'Drum kits')
  .map(([id]) => id));

export function isDrumPerformance(instrument: Instrument) {
  return instrument.performance ? instrument.performance.kind === 'drums' : getInstrumentPads(instrument).length > 0;
}

// Common percussion roles and their display vocabulary. The library supplies all key assignments.
const drumTerms: Record<string, string> = {
  kick: '底鼓', snare: '军鼓', 'cross-stick': '横棒击鼓边', rim: '鼓边击', clap: '拍手',
  'closed-hat': '闭合踩镲', 'open-hat': '开放踩镲', 'floor-tom': '落地通鼓',
  'high-tom': '高音通鼓', tom: '通鼓', ride: '叮叮镲', cowbell: '牛铃',
  roll: '滚奏', tambourine: '铃鼓', 'wood-block': '木鱼', triangle: '三角铁',
  cymbal: '钹', timpani: '定音鼓', 'tam-tam': '大锣',
};

export function getInstrumentPads(instrument: Instrument): InstrumentPad[] {
  if (instrument.performance) return instrument.performance.pads ?? [];
  if (instrument.regions.length < 2) return [];
  const named = new Map<number, InstrumentPad>();
  const keys = new Set<number>();
  let kit: string | undefined;
  for (const region of instrument.regions) {
    if (!region.fixedPitch || region.playback !== 'one-shot' || region.keyLow !== region.keyHigh) return [];
    keys.add(region.keyLow);
    if (!region.synth) continue; // Sampled articulations can share the key with its original named voice.
    const owner = /^(.*)-\d+$/.exec(region.synth.id)?.[1];
    if (!owner || !kitIds.has(owner) || (kit && kit !== owner)) return [];
    kit = owner;
    const en = region.synth.name;
    const term = en.toLowerCase().replace(/\s+/g, '-');
    const id = term === 'bass-drum' ? 'kick' : term;
    if (!/^[a-z][a-z0-9-]{0,59}$/.test(id) || ['constructor', 'prototype'].includes(id)) return [];
    const existing = named.get(region.keyLow);
    if (existing && existing.id !== id) return [];
    const zh = Object.hasOwn(drumTerms, id) ? drumTerms[id] : en;
    named.set(region.keyLow, { id, midi: region.keyLow, name: en, names: { zh, en } });
  }
  const pads = [...named.values()].sort((a,b) => a.midi - b.midi);
  return pads.length === keys.size && new Set(pads.map(pad => pad.id)).size === pads.length ? pads : [];
}
