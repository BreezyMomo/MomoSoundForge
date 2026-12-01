import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { fromPreset } from "../src/presets";
import { encodeSamples, makeLayer, wrapProject } from "../src/model";
import { renderProject } from "../src/engine";
import {
  listSavedSounds,
  listEditorDrafts,
  openDraftWriter,
  readDraft,
  readSavedSound,
  renameSavedSound,
  saveSoundToLibrary,
  setSavedSoundDeleted,
  writeDraft,
} from "../src/storage";

beforeEach(() => vi.stubGlobal("indexedDB", new IDBFactory()));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const sound = () => fromPreset("deny", "Saved effect", (key) => key);

describe("persistent editable sound library", () => {
  it("persists library classification independently of the editable sound", async () => {
    const project = sound();
    const entry = await saveSoundToLibrary(
      project,
      renderProject(project),
      undefined,
      "magic",
    );
    expect((await listSavedSounds())[0].category).toBe("magic");
    await renameSavedSound(entry.id, "Renamed", "motion");
    await setSavedSoundDeleted(entry.id, true);
    await setSavedSoundDeleted(entry.id, false);
    expect((await listSavedSounds())[0].category).toBe("motion");
    expect(await readSavedSound(entry.id)).toEqual({
      ...project,
      name: "Renamed",
    });
  });
  it("upgrades the database without changing the native draft", async () => {
    const project = sound();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("momo-sound-forge", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("drafts");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result,
          tx = db.transaction("drafts", "readwrite");
        tx.objectStore("drafts").put(project, "current");
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
      };
    });
    expect(await readDraft()).toEqual(project);
    expect(await listEditorDrafts()).toMatchObject([{id:"current",name:project.name}]);
    await writeDraft({...project, name:"Second work"}, "studio-editor-second");
    expect((await listEditorDrafts()).map(d => d.id)).toEqual(["studio-editor-second","current"]);
    expect(await listSavedSounds()).toEqual([]);
    const saved = await saveSoundToLibrary(project, renderProject(project));
    await writeDraft({ ...project, name: "Another draft" });
    expect((await readDraft())?.name).toBe("Another draft");
    expect((await readSavedSound(saved.id)).name).toBe("Saved effect");
  });
  it("keeps parallel edits on separate drafts and queues further edits on the same copy", async () => {
    const key = "studio-editor-original", project = sound();
    await writeDraft(project,key);
    const a = await openDraftWriter(key), b = await openDraftWriter(key);
    try {
      expect(await a.save({...project,name:"First tab"})).toBe(key);
      const [fork,again] = await Promise.all([
        b.save({...project,name:"Second tab"}), b.save({...project,name:"Later edit"}),
      ]);
      expect(fork).not.toBe(key);
      expect(again).toBe(fork);
      expect((await readDraft(key))?.name).toBe("First tab");
      expect((await readDraft(fork))?.name).toBe("Later edit");
      expect(await listEditorDrafts()).toHaveLength(2);
    } finally { a.close(); b.close(); }
  });
  it("reports a rejected draft write and keeps the previous draft available for retry", async () => {
    const key = "studio-editor-retry", project = sound();
    await writeDraft(project, key);
    const writer = await openDraftWriter(key);
    try {
      const quotaError = new DOMException("Full", "QuotaExceededError");
      vi.spyOn(IDBObjectStore.prototype, "add").mockImplementationOnce(() => { throw quotaError; });
      const edited = { ...project, name: "Latest edit" };
      await expect(writer.save(edited)).rejects.toBe(quotaError);
      expect(writer.possibleForks).toEqual([]);
      expect((await readDraft(key))?.name).toBe(project.name);
      expect(await writer.save(edited)).toBe(key);
      expect((await readDraft(key))?.name).toBe(edited.name);
    } finally { writer.close(); }
  });
  it("recovers the last committed edit even when the writing tab closes before resolving its destination", async () => {
    const key = "studio-editor-reload", project = sound();
    await writeDraft(project,key);
    const first = await openDraftWriter(key), stale = await openDraftWriter(key);
    await first.save({...project,name:"Original"});
    first.close();
    const exiting = stale.save({...project,name:"Recovered copy"}).catch(()=>{});
    stale.close();
    await exiting;
    const drafts = await listEditorDrafts();
    expect(drafts.map(d=>d.name).sort()).toEqual(["Original","Recovered copy"]);
    const copy = drafts.find(d=>d.conflictCopy)!;
    expect((await readDraft(copy.id))?.name).toBe("Recovered copy");
    expect((await listEditorDrafts()).length).toBe(2);
  });
  it("stores nested samples as an independent snapshot and keeps only previews in the index", async () => {
    const child = sound();
    child.assets.sample = {
      id: "sample",
      name: "sample.wav",
      sampleRate: 8000,
      channels: [
        encodeSamples(
          Float32Array.from(
            { length: 2000 },
            (_, i) => Math.sin(i * 0.2) * 0.3,
          ),
        ),
      ],
    };
    child.inputs.push(
      makeLayer({ type: "sample", assetId: "sample", duration: 0.25 }),
    );
    const project = wrapProject(wrapProject(child)),
      expected = renderProject(project),
      entry = await saveSoundToLibrary(project, expected);
    child.inputs[0].player.frequency = 999;
    project.inputs[0].player.mix!.master = 0;
    const restored = await readSavedSound(entry.id),
      actual = renderProject(restored);
    expect(actual.left).toEqual(expected.left);
    expect(actual.right).toEqual(expected.right);
    expect(
      restored.inputs[0].player.mix!.inputs[0].player.mix!.assets
        .sample,
    ).toBeDefined();
    const index = await listSavedSounds();
    expect(index).toHaveLength(1);
    expect(index[0]).not.toHaveProperty("project");
    expect(index[0].layerCount).toBe(5);
    expect(index[0].thumbnail).toHaveLength(160);
    expect(index[0].thumbnail.every(Number.isFinite)).toBe(true);
    restored.inputs[0].gain = 0;
    expect((await readSavedSound(entry.id)).inputs[0].gain).toBe(1);
  });
  it("updates, renames, removes and restores a saved sound without changing its instances", async () => {
    const project = sound(),
      audio = renderProject(project),
      entry = await saveSoundToLibrary(project, audio),
      instance = await readSavedSound(entry.id);
    const updated = { ...project, name: "Tuned effect", master: 0.5 };
    await saveSoundToLibrary(updated, renderProject(updated), entry.id);
    expect(await listSavedSounds()).toHaveLength(1);
    expect((await readSavedSound(entry.id)).master).toBe(0.5);
    expect(instance.master).toBe(project.master);
    await renameSavedSound(entry.id, " Renamed effect ");
    expect((await readSavedSound(entry.id)).name).toBe("Renamed effect");
    expect((await listSavedSounds())[0].name).toBe("Renamed effect");
    await setSavedSoundDeleted(entry.id, true);
    expect((await listSavedSounds())[0].deleted).toBe(true);
    await setSavedSoundDeleted(entry.id, false);
    expect((await listSavedSounds())[0].deleted).toBe(false);
    expect((await readSavedSound(entry.id)).inputs).toEqual(updated.inputs);
    await expect(readSavedSound("missing")).rejects.toThrow();
  });
  it("rolls back both payload and index when a write transaction fails", async () => {
    const project = sound(),
      audio = renderProject(project),
      entry = await saveSoundToLibrary(project, audio),
      put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
      this: IDBObjectStore,
      value,
      key,
    ) {
      if (this.name === "sound-index") {
        this.transaction.abort();
        return {} as IDBRequest<IDBValidKey>;
      }
      return put.call(this, value, key);
    });
    await expect(
      saveSoundToLibrary(
        { ...project, name: "Failed update" },
        audio,
        entry.id,
      ),
    ).rejects.toThrow();
    expect((await readSavedSound(entry.id)).name).toBe(project.name);
    expect((await listSavedSounds())[0].name).toBe(project.name);
  });
});
