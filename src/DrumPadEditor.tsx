import { useRef } from 'react';
import { Button } from '@momo/workbench/react';
import { Play, Plus, Square, Trash2 } from 'lucide-react';
import { t, useLanguage } from './i18n';
import { addDrumPad, removeDrumPad, renameDrumPad } from './drumPadEditing';
import { playableNoteMappings } from './instrumentMapping';
import type { Instrument, SampleRegion } from './instruments';
import { getInstrumentPads, getPerformanceEditor } from './performanceEditors';
import type { InstrumentDefinition } from './soundDefinitions';

type Props = {
  definition: InstrumentDefinition;
  onChange: (next: InstrumentDefinition) => void;
  onChoose: (midi: number, region: SampleRegion | undefined, label: string) => void;
  onPreview: (midi: number, region: SampleRegion) => void;
  describeVariant: (region: SampleRegion, mappings: SampleRegion[], instrument: Instrument) => string;
  onStop: () => void;
  onError: (error: unknown) => void;
  playback: string | null;
  previewKey: string;
  status: string;
};

export function DrumPadEditor({ definition, onChange, onChoose, onPreview, describeVariant, onStop, onError, playback, previewKey, status }: Props) {
  const { instrument } = definition;
  const pads = getInstrumentPads(instrument);
  const adapter = getPerformanceEditor(instrument);
  const english = !useLanguage().startsWith('zh');
  const focusPad = useRef<string | null>(null);
  const addPad = () => {
    try {
      const next = addDrumPad(definition, t('instrument.untitledPad', pads.length + 1));
      focusPad.current = next.instrument.performance!.pads!.at(-1)!.id;
      onChange(next);
    } catch (error) { onError(error); }
  };

  return <section className="instrument-editor instrument-drum-editor">
    <header className="instrument-list-heading">
      <h3>{t('instrument.kitPieces')}</h3>
      <Button size="sm" variant="outline" disabled={pads.length >= 128} onClick={addPad}><Plus size={14}/>{t('instrument.addPad')}</Button>
    </header>
    <ul className="instrument-drum-list">
      {pads.map(pad => {
        const label = adapter.label(instrument, pad.midi, english);
        const mappings = playableNoteMappings(definition, pad.midi);
        return <li key={pad.id} className="instrument-drum-row">
          <label className="resource-field">
            <span>{t('instrument.padName')}</span>
            <input key={label} type="text" maxLength={120} defaultValue={label} aria-label={t('instrument.renamePad', label)}
              ref={field => { if (field && focusPad.current === pad.id) { focusPad.current = null; field.focus(); field.select(); } }}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.currentTarget.value = label; e.currentTarget.blur(); }
                if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
              }}
              onBlur={e => {
                const field = e.currentTarget;
                if (field.value.trim() === label) { field.value = label; return; }
                try { onChange(renameDrumPad(definition, pad.id, field.value)); }
                catch (error) { field.value = label; onError(error); }
              }}/>
          </label>
          <div className="instrument-drum-sources">
            {mappings.length === 0 ? <Button size="sm" variant="outline" aria-label={t('instrument.addForNote', label)}
              onClick={() => onChoose(pad.midi, undefined, label)}>{t('instrument.addSource')}</Button> :
              mappings.map(region => {
                const source = region.synth?.name ?? definition.assets[region.assetId]?.name;
                const variant = mappings.length > 1 ? describeVariant(region, mappings, instrument) : '';
                const target = variant ? label + ' · ' + variant : label;
                const playing = playback === previewKey + ':note:' + pad.midi + ':' + region.id;
                const audition = t(playing ? 'instrument.stopAudition' : 'instrument.audition', target);
                return <div key={region.id} className="instrument-note-source">
                  <Button size="sm" variant="outline" className="instrument-source-choice"
                    aria-label={t('instrument.changeSource', target)} onClick={() => onChoose(pad.midi, region, target)}>
                    <span>{source}</span>{variant && <small>{variant}</small>}
                  </Button>
                  <Button size="icon" variant="ghost" aria-label={audition} title={audition} aria-pressed={playing}
                    onClick={() => playing ? onStop() : onPreview(pad.midi, region)}>{playing ? <Square size={15}/> : <Play size={15}/>}</Button>
                </div>;
              })}
          </div>
          <Button size="icon" variant="ghost" title={t('instrument.removePad', label)} aria-label={t('instrument.removePad', label)}
            onClick={() => onChange(removeDrumPad(definition, pad.id))}><Trash2 size={15}/></Button>
        </li>;
      })}
    </ul>
    {status && <p role="status" className="field-help">{status}</p>}
  </section>;
}
