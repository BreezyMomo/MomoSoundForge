import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkbenchProvider } from "@momo/workbench/react";
import { createAppearance } from "@momo/workbench/appearance";
import { describe, expect, it, vi } from "vitest";
import { emptyScore } from "../src/instruments";
import { noteTrackDefinition } from "../src/soundDefinitions";
import { BASIC_SYNTH } from "../src/synthesizers";
import { makeComposition, makeLayer, makeProject, type Project } from "../src/model";
import { barRulerTicks, trackHues, trackTitle, type TrackHeight } from "../src/trackLayout";
import { TreeTimeline } from "../src/TreeTimeline";
import { LayerToolbar } from "../src/LayerToolbar";
import { BarPosition } from "../src/MixOverview";
import { language, t } from "../src/i18n";

function renderTree(root: Project, trackHeight: TrackHeight = "compact",
  overrides: Partial<ComponentProps<typeof TreeTimeline>> = {}) {
  const id = root.inputs[0]?.id ?? "";
  const children = createElement(TreeTimeline, {
    root, trackHeight, bpm: root.bpm, viewPath: [], selected: { path: [], id }, ids: [id],
    result: null, ready: false, cue: 0, duration: root.duration, zoom: 1, playing: null,
    snap: false, expandedTrack: "", onZoom: vi.fn(), onSelect: vi.fn(), onPatch: vi.fn(),
    onClearSelection: vi.fn(), onDeleteSelection: vi.fn(), onDeleteNode: vi.fn(), onMove: vi.fn(),
    onTiming: vi.fn(), onSeekStart: vi.fn(), onSeek: vi.fn(), onSeekEnd: vi.fn(), onPreview: vi.fn(),
    onOpenNotes: vi.fn(), onCollapseNotes: vi.fn(), renderNotes: vi.fn(), onBegin: vi.fn(),
    renderAdd: vi.fn(), onChooseNoteVoice: vi.fn(), renderToolbar: vi.fn(), ...overrides,
  });
  return renderToStaticMarkup(createElement(WorkbenchProvider, { appearance: createAppearance(), language, children }));
}

describe("track headers", () => {
  it("places the master below the project ruler but never on a local group ruler", () => {
    const child = makeLayer({ type: "instrument", score: emptyScore() });
    const group = makeComposition({ ...makeProject("inside"), inputs: [child] });
    const root = { ...makeProject("test"), inputs: [group] };
    const masterTrack = createElement("div", { className: "test-master" });
    const html = renderTree(root, "compact", { masterTrack });
    expect(html.indexOf("test-master")).toBeGreaterThan(html.indexOf("tree-ruler"));
    expect(html.indexOf("test-master")).toBeLessThan(html.indexOf("layer-row"));
    expect(renderTree(root, "compact", { masterTrack, viewPath: [group.id] })).not.toContain("test-master");
  });

  it("shows first-track actions only while the project is empty", () => {
    const project = makeProject("test");
    const emptyState = createElement("button", null, t("track.first"));
    expect(renderTree(project, "compact", { emptyState })).toContain(t("track.first"));
    const track = makeLayer({ type: "instrument", score: emptyScore() });
    expect(renderTree({ ...project, inputs: [track] }, "compact", { emptyState })).not.toContain(t("track.first"));
  });

  it("shows the actual bar and beat, including the last beat at the project end", () => {
    const view = (position: number) => renderToStaticMarkup(createElement(BarPosition, {
      position, duration: 30, tempo: 96, onSeek: vi.fn(),
    }));
    expect(view(0)).toContain(t("track.barBeat", 1, 1));
    expect(view(12)).toContain(t("track.barBeat", 5, 4));
    expect(view(30)).toContain(t("track.barBeat", 12, 4));
  });

  it("preserves the accessible name and mix actions in compact view without changing the project", () => {
    const name = "Guitar · Melody";
    const root = { ...makeProject("music"), bpm: 120,
      inputs: [makeLayer({ type: "instrument", score: emptyScore(), name, gain: 1.17 })] };
    const original = structuredClone(root);
    const html = renderTree(root);
    expect(html).toContain("<strong>Guitar</strong>");
    expect(html).toContain(`aria-label="${name}"`);
    expect(html).toContain(t("tree.preview", name));
    expect(html).toContain(t("editor.solo"));
    expect(html).toContain(t("editor.muted"));
    expect(html).toContain(t("track.volume", name));
    expect(html).toContain("117%");
    expect(html).toContain(t("grid.barTime", 1, 0));
    expect(renderTree(root, "detailed")).toContain(`<strong>${name}</strong>`);
    expect(root).toEqual(original);
  });

  it("does not let a track fader override automation or a mapped gain control", () => {
    const layer = makeLayer({ type: "instrument", score: emptyScore(), name: "Bass" });
    const root: Project = { ...makeProject("music"), inputs: [layer] };
    layer.automation = { gain: [{ time: 0, value: 0.5 }, { time: 1, value: 1 }] };
    const automated = renderTree(root);
    expect(automated).toContain(t("pro.curveControlled"));
    expect(automated).not.toContain(t("track.volume", layer.name));
    delete layer.automation;
    root.controls = [{ id: "m", name: "Power", min: 0, max: 1, defaultValue: 0.5,
      mappings: [{ layerId: layer.id, parameter: "gain", low: 0, high: 1 }] }];
    const mapped = renderTree(root);
    expect(mapped).toContain(t("pro.controlled", "Power"));
    expect(mapped).not.toContain(t("track.volume", layer.name));
    expect(mapped).not.toContain(t("grid.barTime", 1, 0));
  });

  it("keeps similar names distinct and colours stable when tracks move", () => {
    const layers = Array.from({ length: 16 }, (_, i) => makeLayer({ id: String(i), name: "Bass · " + i }));
    const colours = trackHues(layers);
    expect(new Set(colours.values()).size).toBe(layers.length);
    expect(trackTitle(layers[0], layers)).toBe("Bass · 0");
    layers[0].name = "Flute";
    expect(trackHues(layers.reverse())).toEqual(colours);
  });
});

describe("music timeline", () => {
  it("keeps whole-track actions out of the phrase toolbar and leaves sound effects in track view", () => {
    const toolbar = (bpm: number | undefined, phraseMode: boolean) => renderToStaticMarkup(
      createElement(LayerToolbar, {
        bpm, phraseMode, onPhraseMode: vi.fn(), path: [], groups: [], ids: ["voice"],
        handMode: false, onHandMode: vi.fn(), onZoomView: vi.fn(), trackHeight: "compact",
        onTrackHeight: vi.fn(), canResetCrop: false, onResetCrop: vi.fn(), snap: true, onSnap: vi.fn(),
        zoom: 1, onZoom: vi.fn(), duration: 10, canDuplicate: true, onDuplicate: vi.fn(), onDelete: vi.fn(),
        canGroup: false, onGroup: vi.fn(), onMove: vi.fn(), waveformHelp: "", tailLimited: false, children: null,
      }),
    );
    const phrases = toolbar(120, true);
    expect(phrases).toContain(t("track.mode"));
    expect(phrases).toContain(t("track.snap"));
    expect(phrases).toContain(t("track.selectedTracks", 1));
    expect(phrases).not.toContain(t("track.deleteTracks"));
    expect(phrases).not.toContain(t("track.duplicateTracks"));
    expect(toolbar(120, false)).toContain(t("tree.deleteSelection"));
    const effects = toolbar(undefined, false);
    expect(effects).not.toContain(t("track.mode"));
    expect(effects).toContain(t("pro.snap"));
  });

  it("places phrase content on the same ruler as nested tracks and restores clips for the piano roll", () => {
    const score = emptyScore();
    score.instruments.push(noteTrackDefinition(BASIC_SYNTH).instrument);
    const layer = makeLayer({ type: "instrument", score, start: 0.75 });
    const group = makeComposition({ ...makeProject("group"), inputs: [layer] });
    group.start = 3;
    group.sourceStart = 1;
    group.duration = 7;
    const unbound = makeLayer({ type: "instrument", score: emptyScore() });
    const root = { ...makeProject("music"), bpm: 120, inputs: [group, unbound] };
    const renderPhraseLane = vi.fn(() => "phrase content");
    const props = { phraseMode: true, renderPhraseLane, snap: true, cue: 4 };
    const phrases = renderTree(root, "compact", props);
    expect(phrases).toContain("phrase-lane");
    expect(phrases).toContain("phrase content");
    expect(phrases).toContain(t("add.chooseVoice"));
    expect(renderPhraseLane).toHaveBeenCalledTimes(1);
    expect(renderPhraseLane).toHaveBeenCalledWith(expect.objectContaining({
      offset: 2, bpm: 120, duration: root.duration, snap: true, cue: 4,
      address: { path: [group.id], id: layer.id }, audible: { start: 3, end: 10 },
    }));
    const expandedTrack = JSON.stringify([group.id, layer.id]);
    const grid = renderTree(root, "compact", { ...props, expandedTrack });
    expect(grid).not.toContain("phrase-lane");
    expect(grid).toContain("clip-move");
    expect(renderPhraseLane).toHaveBeenCalledTimes(1);
    expect(renderTree(root, "compact", { ...props, renderPhraseLane: () => null })).not.toContain("phrase-lane");
  });

  it("labels bars in 4/4 and shows the exact end time without a phantom next bar", () => {
    expect(barRulerTicks(8, 650, 120)).toEqual([
      { bar: 1, time: 0 }, { bar: 2, time: 2 }, { bar: 3, time: 4 }, { bar: 4, time: 6 }, { time: 8 },
    ]);
    expect(barRulerTicks(8.05, 650, 120).slice(-2)).toEqual([{ bar: 4, time: 6 }, { time: 8.05 }]);
    expect(barRulerTicks(16, 650, 60)[2]).toEqual({ bar: 3, time: 8 });
  });

  it("thins labels on small screens and caps work at extreme zoom", () => {
    expect(barRulerTicks(35, 150, 120)).toEqual([{ bar: 1, time: 0 }, { time: 35 }]);
    expect(barRulerTicks(35, 640, 120)[1]).toEqual({ bar: 5, time: 8 });
    expect(barRulerTicks(1_000_000, 1_000_000, 300).length).toBeLessThanOrEqual(513);
  });
});
