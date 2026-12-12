import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { emptyScore } from "../src/instruments";
import { makeLayer, makeProject, type Project } from "../src/model";
import { barRulerTicks, trackHues, trackTitle, type TrackHeight } from "../src/trackLayout";
import { TreeTimeline } from "../src/TreeTimeline";
import { t } from "../src/i18n";

function renderTree(root: Project, trackHeight: TrackHeight = "compact") {
  const id = root.inputs[0].id;
  return renderToStaticMarkup(createElement(TreeTimeline, {
    root, trackHeight, bpm: root.bpm, viewPath: [], selected: { path: [], id }, ids: [id],
    result: null, ready: false, cue: 0, duration: root.duration, zoom: 1, playing: null,
    snap: false, expandedTrack: "", onZoom: vi.fn(), onSelect: vi.fn(), onPatch: vi.fn(),
    onClearSelection: vi.fn(), onDeleteSelection: vi.fn(), onDeleteNode: vi.fn(), onMove: vi.fn(),
    onTiming: vi.fn(), onSeekStart: vi.fn(), onSeek: vi.fn(), onSeekEnd: vi.fn(), onPreview: vi.fn(),
    onOpenNotes: vi.fn(), onCollapseNotes: vi.fn(), renderNotes: vi.fn(), onBegin: vi.fn(),
    renderAdd: vi.fn(), onChooseNoteVoice: vi.fn(), renderToolbar: vi.fn(),
  }));
}

describe("track headers", () => {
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
