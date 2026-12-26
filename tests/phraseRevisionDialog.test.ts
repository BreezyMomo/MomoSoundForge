import { createElement, type PropsWithChildren } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { PhraseRevisionDialog } from "../src/PhraseRevisionDialog";
import { MusicContext, MusicExchange, type MusicBridge } from "../src/studio/musicExchange";
import { createStarterVoice, padNote } from "../src/phraseEditing";
import { definitionProject } from "../src/soundDefinitions";
import { t } from "../src/i18n";

// Render the dialog content without mounting a browser portal or an audio device.
vi.mock("@momo/workbench/react", async importOriginal => {
  const children = (props: PropsWithChildren) => props.children;
  return { ...await importOriginal<typeof import("@momo/workbench/react")>(),
    Dialog: children, DialogContent: children, DialogTitle: children };
});
vi.mock("../src/studio/useStudioAudio", () => ({ useStudioAudio: () => ({ playing: "" }) }));

it("opens on the original take, with local choices offline and a separate opt-in for AI", () => {
  const base = definitionProject(createStarterVoice("flute"));
  const layer = base.inputs[0], score = layer.player.score!;
  score.bpm = 120;
  score.notes = [0, 1, 2].map(beat => padNote(score.instruments[0], 60, beat));
  base.duration = layer.duration = layer.sourceEnd = 2;
  const revision = { base, range: { path: [], id: layer.id, fromBeat: 0, toBeat: 4 },
    playback: { start: 0, end: 2 }, bars: "1" };
  const before = JSON.stringify(base);
  const onApply = vi.fn(), model = vi.fn();
  const panel = (connected: boolean) => {
    const value: MusicBridge = {
      status: connected ? { state: "connected", pageId: "page" } : { state: "disconnected" },
      model, exchange: new MusicExchange(), connect: vi.fn(), disconnect: vi.fn(),
    };
    return renderToStaticMarkup(createElement(MusicContext.Provider, { value },
      createElement(PhraseRevisionDialog, { revision, onApply, onClose: vi.fn() })));
  };
  const offline = panel(false);
  for (const key of ["original", "sparse", "soft", "accent", "solo", "mix", "apply", "connect"])
    expect(offline).toContain(t("phraseRev." + key));
  expect(offline).not.toContain("<textarea");
  const online = panel(true);
  expect(online).toContain(t("phraseRev.privacy"));
  expect(online).toContain(t("aiMusic.mcpRevise"));
  expect(online).toContain("<textarea");
  expect(model).not.toHaveBeenCalled();
  expect(onApply).not.toHaveBeenCalled();
  expect(JSON.stringify(base)).toBe(before);
});
