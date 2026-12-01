import type { ComponentType } from 'react';
import type { Instrument } from './instruments';
import { noteTrackDefinition, type InstrumentDefinition } from './soundDefinitions';
import type { InstrumentEditorProps } from './InstrumentEditor';
import type { PhraseGridProps } from './PhraseGrid';
import type { BasicScoreEditorProps } from './BasicScoreEditor';
import { getInstrumentPads, isDrumPerformance } from './instrumentPads';
import { pitchName } from './noteEditing';
import { playableKeys } from './phraseEditing';
import { language, t } from './i18n';
import { authoredSynth } from './synthesizers';
import { STARTER_SC_SOURCE } from './supercollider/authoredSynth';
import { PIANO_KEY_RANGE, setInstrumentRange } from './instrumentEditing';
import { uid } from './model';

export { getInstrumentPads };

/** A trusted application module can supply any of the three views or reuse the generic layout. */
export interface PerformanceEditor {
  id: string;
  nameKey: string;
  layout: 'pitch' | 'lanes';
  /** Choose a built-in author independently of the score layout. A component can override it. */
  authoring?: 'note-mapping' | 'drum-pads';
  rowLabelKey: string;
  scoreLabels?: { button: string; open: string; collapse: string; help: string };
  messages?: Record<string, { zh: string; en: string }>;
  rows(instrument: Instrument): number[];
  label(instrument: Instrument, midi: number, english: boolean): string;
  create(): InstrumentDefinition | Promise<InstrumentDefinition>;
  authorComponent?: ComponentType<InstrumentEditorProps>;
  scoreComponent?: ComponentType<PhraseGridProps>;
  basicComponent?: ComponentType<BasicScoreEditorProps>;
}

const pitch: PerformanceEditor = {
  id: 'pitch', nameKey: 'definition.pitchedInstrument', layout: 'pitch', rowLabelKey: 'note.basic.pitch',
  rows: playableKeys,
  label: (_, midi) => pitchName(midi),
  create() {
    const bell = authoredSynth(STARTER_SC_SOURCE, t('instrument.starterBell'), uid());
    const definition = noteTrackDefinition(bell);
    definition.instrument.name = t('definition.untitledInstrument');
    definition.instrument.performance = { kind: 'pitch' };
    Object.assign(definition.instrument.regions[0], { playback: 'one-shot', releaseSeconds: 1 });
    return setInstrumentRange(definition, PIANO_KEY_RANGE.low, PIANO_KEY_RANGE.high);
  },
};

const editors = new Map<string, PerformanceEditor>();

/** Register once at application startup. Sound libraries only declare the id and carry data. */
export function registerPerformanceEditor(editor: PerformanceEditor) {
  if (!/^[a-z][a-z0-9-]{0,59}$/.test(editor.id) || editors.has(editor.id))
    throw Error('Invalid or duplicate performance editor: ' + editor.id);
  editors.set(editor.id, editor);
}

registerPerformanceEditor(pitch);

// Only application-installed modules participate. Instrument files never supply executable code.
const installed = import.meta.glob<PerformanceEditor>('./performanceModes/*.performance.ts', { eager: true, import: 'default' });
for (const editor of Object.values(installed)) registerPerformanceEditor(editor);

export const performanceEditorOptions = () => [...editors.values()];

export function performanceEditorText(editor: PerformanceEditor, key: string) {
  return editor.messages?.[key]?.[language.interfaceLanguage().startsWith('zh') ? 'zh' : 'en'] ?? t(key);
}

export function getPerformanceEditor(instrument?: Instrument): PerformanceEditor {
  if (instrument?.performance) return editors.get(instrument.performance.kind) ?? pitch;
  return instrument && isDrumPerformance(instrument) ? editors.get('drums') ?? pitch : pitch;
}
