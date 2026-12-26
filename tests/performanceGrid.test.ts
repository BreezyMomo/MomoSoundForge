import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PhraseGrid } from "../src/PhraseGrid";
import { SelectedNoteProperties } from "../src/BasicScoreEditor";
import { InstrumentEditor } from "../src/InstrumentEditor";
import { createStarterVoice, padNote } from "../src/phraseEditing";
import { scoreRegions } from "../src/instruments";
import { definitionProject } from "../src/soundDefinitions";
import { language, t } from "../src/i18n";
import { getPerformanceEditor, performanceEditorOptions, registerPerformanceEditor } from "../src/performanceEditors";

function gridProps(definition: ReturnType<typeof createStarterVoice>): ComponentProps<typeof PhraseGrid> {
  const project = definitionProject(definition);
  return {
    project, layer:project.inputs[0], initialBeat:0, follow:false, inspectorHost:null,
    selectedNote:"", inspectorVisible:false, onSelectNote:vi.fn(), onWrite:vi.fn(),
    onChoose:vi.fn(), onAudition:vi.fn(), onProject:vi.fn(), rememberPitchView:vi.fn(),
    onShowInspector:vi.fn(), onReturnToTrack:vi.fn(), onSeekTime:vi.fn(),
    timeline:{viewport:{current:null}, offset:0, duration:project.duration, cue:0,
      onGuide:vi.fn(), zoomForNotes:vi.fn(), snapOnset:vi.fn()},
  };
}

describe("performance grid routing", () => {
  const chordActions = ["strum", "sequential-strike", "arpeggiate", "sequential-pluck"] as const;
  it.each(chordActions)("offers only the declared %s action for a selected playable pitched chord", action => {
    const props = gridProps(createStarterVoice("flute"));
    const score = props.layer.player.score!;
    const instrument = score.instruments[0];
    instrument.performance = {kind:"pitch", settings:{chordAction:action}};
    const first = padNote(instrument, 60, 0);
    const second = padNote(instrument, 64, 0);
    score.notes = [first, second];
    const html = () => renderToStaticMarkup(createElement(PhraseGrid, props));
    const label = t("grid.chordAction." + action);
    expect(html()).not.toContain(label);
    props.selectedNote = first.id;
    const shown = html();
    expect(shown).toContain(label);
    for (const other of chordActions.filter(option => option !== action))
      expect(shown).not.toContain(t("grid.chordAction." + other));
    score.notes = [first, {...second, articulation:"missing"}];
    expect(html()).not.toContain(label);
    score.notes = [first, second];
    props.timeline.placement = {...props.layer, speed:2, reverse:true};
    expect(html()).not.toContain(label);
    props.timeline.placement = {...props.layer, speed:2, reverse:false};
    expect(html()).toContain(label);
    instrument.performance = {kind:"pitch"};
    expect(html()).not.toContain(label);
    instrument.performance = {kind:"drums",settings:{chordAction:action},pads:[
      {id:"first",midi:60,name:"First"}, {id:"second",midi:64,name:"Second"},
    ]};
    expect(html()).not.toContain(label);
  });

  it("shows every named kit piece in authored order, including non-adjacent keys", () => {
    const definition = createStarterVoice("drum");
    const pads = [
      {id:"snare",midi:38,name:"Studio snare",names:{zh:"录音棚军鼓",en:"Studio snare"}}, {id:"kick",midi:36,name:"Low kick"},
      {id:"ride",midi:51,name:"Dark ride"},
    ];
    const region = definition.instrument.regions[0];
    const emptyPad = {id:"spare",midi:45,name:"Spare pad"};
    definition.instrument.performance = {kind:"drums",pads:[...pads,emptyPad]};
    definition.instrument.regions = pads.map(pad => ({
      ...region, id:pad.id, keyLow:pad.midi, keyHigh:pad.midi, rootMidi:pad.midi,
    }));
    definition.instrument.keyRange = {low:36,high:51};
    const props = gridProps(definition);
    const score = props.layer.player.score!;
    const hit = padNote(score.instruments[0], 38, 0);
    score.notes = [hit, {...hit, id:"previous-mapping",midi:44,start:1}];
    const html = renderToStaticMarkup(createElement(PhraseGrid,props));
    expect(Array.from(html.matchAll(/data-grid-pitch="(\d+)"/g), row => Number(row[1]))).toEqual([38,36,51,45,44]);
    const snareName = language.interfaceLanguage().startsWith("zh") ? "录音棚军鼓" : "Studio snare";
    for (const name of [snareName,"Low kick","Dark ride"]) expect(html).toContain(t("phrase.audition",name));
    expect(html).not.toContain(t("grid.pitchRange"));
    expect(html).toMatch(/data-grid-pitch="45"><button[^>]+disabled/);
    const fields = renderToStaticMarkup(createElement(SelectedNoteProperties,{
      score,note:hit,onUpdate:vi.fn(),onRemove:vi.fn(),onAudition:vi.fn(),
    }));
    expect(fields).toContain(t("grid.drumPiece"));
    expect(fields).toContain(snareName);
    expect(fields).toContain(t("note.basic.strength"));
  });

  it("keeps the octave selector on pitched instruments", () => {
    const props = gridProps(createStarterVoice("flute"));
    const html = renderToStaticMarkup(createElement(PhraseGrid,props));
    expect(html).toContain(t("grid.pitchRange"));
  });

  it("shows note expression and its A/B actions only when the selected voice can play it", () => {
    const props = gridProps(createStarterVoice("flute"));
    const score = props.layer.player.score!;
    const voice = score.instruments[0];
    const note = padNote(voice, 60, 0);
    note.expression = { slide: -200, curve: [[0, .2], [.5, 1], [1, .3]] };
    score.notes = [note];
    const inspector = () => renderToStaticMarkup(createElement(SelectedNoteProperties, {
      score, note, region: scoreRegions(score, props.layer.player.noiseSeed).get(note.id),
      onUpdate: vi.fn(), onRemove: vi.fn(), onAudition: vi.fn(),
    }));
    const playable = inspector();
    for (const key of ["title", "active", "scoop", "curve", "before", "after"])
      expect(playable).toContain(t("note.expression." + key));
    for (const region of voice.regions) region.fixedPitch = true;
    const paused = inspector();
    expect(paused).toContain(t("note.expression.paused"));
    expect(paused).not.toContain(t("note.expression.after"));
    delete note.expression;
    expect(inspector()).not.toContain(t("note.expression.title"));
  });

  it("offers pitched playing styles only on keys with a mapping, preserving the choice on imported notes", () => {
    const definition = createStarterVoice("flute");
    const inst = definition.instrument;
    inst.regions.push({...inst.regions[0], id:"quiet-middle-c", keyLow:60, keyHigh:60, articulation:"quiet"});
    const {score} = gridProps(definition).layer.player;
    const fields = (midi:number, articulation:string) => {
      const note = {...padNote(inst, midi, 0), articulation};
      return renderToStaticMarkup(createElement(SelectedNoteProperties, {
        score:{...score!,notes:[note]}, note, onUpdate:vi.fn(), onRemove:vi.fn(), onAudition:vi.fn(),
      }));
    };
    const label = t("note.basic.articulation");
    expect(fields(60, inst.regions[0].articulation)).toContain(label);
    expect(fields(62, inst.regions[0].articulation)).not.toContain(label);
    expect(fields(62, "quiet")).toContain(label);
  });

  it("lets a named-row score reuse the ordinary sound mapping author", async () => {
    const id = "test-named-actions";
    registerPerformanceEditor({
      ...getPerformanceEditor(), id, layout: "lanes",
      rows: () => [60], label: () => "Open strings",
      create() {
        const definition = createStarterVoice("flute");
        definition.instrument.performance = {kind:id};
        return definition;
      },
    });
    const mode = performanceEditorOptions().find(editor => editor.id === id)!;
    const definition = await mode.create();
    const author = renderToStaticMarkup(createElement(InstrumentEditor,{
      definition, playback:null, previewKey:"test", onChange:vi.fn(), onChooseSource:vi.fn(),
      onRender:vi.fn(), onPreview:vi.fn(), onStop:vi.fn(), onError:vi.fn(),
    }));
    expect(author).toContain(t("phrase.defaultSource"));
    expect(author).not.toContain(t("instrument.kitPieces"));
    expect(renderToStaticMarkup(createElement(PhraseGrid, gridProps(definition)))).toContain(t("phrase.audition","Open strings"));
  });

  it("creates a third-party instrument and routes its author, score, and note views", async () => {
    const id = "test-custom-controls";
    registerPerformanceEditor({
      ...getPerformanceEditor(), id,
      create() {
        const definition = createStarterVoice("flute");
        definition.instrument.performance = {kind:id};
        return definition;
      },
      authorComponent: ({definition}) => createElement("button",null,"Custom author for "+definition.instrument.name),
      scoreComponent: ({instrument}) => createElement("button",null,"Custom score editor for "+instrument?.name),
      basicComponent: () => createElement("button",null,"Custom note editor"),
    });
    const registered = performanceEditorOptions().find(editor => editor.id === id)!;
    const definition = await registered.create();
    expect(getPerformanceEditor(definition.instrument)).toBe(registered);
    const author = renderToStaticMarkup(createElement(InstrumentEditor,{
      definition, playback:null, previewKey:"test", onChange:vi.fn(), onChooseSource:vi.fn(),
      onRender:vi.fn(), onPreview:vi.fn(), onStop:vi.fn(), onError:vi.fn(),
    }));
    expect(author).toContain("Custom author for "+definition.instrument.name);
    const props = gridProps(definition);
    const score = props.layer.player.score!;
    const note = padNote(score.instruments[0],60,0);
    score.instruments.unshift(createStarterVoice("drum").instrument);
    score.notes = [note];
    const view = renderToStaticMarkup(createElement(PhraseGrid,props));
    expect(view).toContain("Custom score editor for "+definition.instrument.name);
    expect(view).toContain(`<option value="${score.instruments[0].id}`);
    props.pitchView = {voiceId:score.instruments[0].id,octave:null};
    expect(renderToStaticMarkup(createElement(PhraseGrid,props))).toContain(t("grid.pitchRange"));
    expect(renderToStaticMarkup(createElement(SelectedNoteProperties,{
      score,note,onUpdate:vi.fn(),onRemove:vi.fn(),onAudition:vi.fn(),
    }))).toContain("Custom note editor");
  });
});
