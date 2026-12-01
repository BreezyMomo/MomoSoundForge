import type { PerformanceEditor } from '../performanceEditors';
import type { InstrumentDefinition } from '../soundDefinitions';
import { language, t } from '../i18n';
import { getInstrumentPads } from '../instrumentPads';
import { uid } from '../model';
import { pitchName } from '../noteEditing';

const drums: PerformanceEditor = {
  id: 'drums', nameKey: 'definition.drumKit', layout: 'lanes', authoring: 'drum-pads', rowLabelKey: 'grid.drumPiece',
  scoreLabels: { button: 'grid.drumHits', open: 'grid.openDrums', collapse: 'grid.collapseDrums', help: 'grid.drumsHelp' },
  rows: instrument => getInstrumentPads(instrument).map(pad => pad.midi),
  label(instrument, midi, english) {
    const pad = getInstrumentPads(instrument).find(p => p.midi === midi);
    return pad?.names?.[english ? 'en' : 'zh'] ?? pad?.name ?? pitchName(midi);
  },
  async create() {
    const { bundledEntries } = await import('../bundledLibrary');
    const template = bundledEntries.find(entry => entry.id === 'sc-electronic-drum-kit');
    if (!template) throw Error('resources.invalid');
    const resource = await template.load(!language.interfaceLanguage().startsWith('zh'));
    const definition = resource.payload as InstrumentDefinition;
    const instrument = definition.instrument;
    return { ...definition, instrument: {
      ...instrument, id: uid(), name: t('definition.untitledDrumKit'),
      performance: { ...instrument.performance, kind: 'drums', pads: getInstrumentPads(instrument) },
    } };
  },
};

export default drums;
