import { describe, expect, it } from "vitest";
import { catalogChordActions, getChordAction } from "../src/instrumentActions";
import { createStarterVoice } from "../src/phraseEditing";
import { definitionProject } from "../src/soundDefinitions";
import { packProject, unpackProject } from "../src/resourcePackage";

describe("instrument-specific playing actions", () => {
  it("matches an older resource using the catalog version and its instrument and voice aliases", () => {
    const inst = createStarterVoice("flute").instrument;
    const profile = {
      entryId:"test-entry", instrumentIds:[inst.id], voiceIds:[inst.regions[0].synth!.id],
      contentIds:["version-1"], chordAction:"sequential-pluck" as const,
    };
    const catalog = {libraryId:"test-library", entries:[{id:"test-entry", kind:"instrument", contentId:"version-1"}]};
    const metadata = {schema:"momo.instrument-performance-profiles/v1" as const, libraryId:"test-library", profiles:[profile]};
    const lookup = catalogChordActions(catalog, metadata);
    expect(lookup({...inst, name:"My renamed instrument"})).toBe("sequential-pluck");
    expect(lookup({...inst, id:"a-personal-instrument"})).toBeUndefined();
    const differentVoice = {...inst.regions[0], synth:{...inst.regions[0].synth!, id:"unrelated"}};
    expect(lookup({...inst, regions:[...inst.regions, differentVoice]})).toBeUndefined();
    expect(catalogChordActions(catalog, {...metadata,libraryId:"another-library"})(inst)).toBeUndefined();
    expect(catalogChordActions({...catalog,entries:[{...catalog.entries[0], contentId:"different-version"}]}, metadata)(inst)).toBeUndefined();
  });

  it("carries the native pitched tongue drum action through score creation and portable save", async () => {
    const drum = createStarterVoice("drum");
    const project = definitionProject(drum);
    const reopened = await unpackProject(await packProject(project));
    expect(getChordAction(reopened.inputs[0].player.score!.instruments[0])).toBe("sequential-strike");
    expect(getChordAction(createStarterVoice("flute").instrument)).toBeUndefined();
    expect(getChordAction({...drum.instrument, performance:{kind:"future-mode",settings:{chordAction:"strum"}}})).toBeUndefined();
    expect(getChordAction({...drum.instrument, performance:{kind:"pitch",settings:{chordAction:"uninstalled"}}})).toBeUndefined();
  });
});
