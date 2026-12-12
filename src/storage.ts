import { projectDocument } from './model';
import { SOUND_CATEGORIES, type SoundCategory } from "./libraryPreferences";
import {
  parseProject,
  projectForSave,
  assertProjectLimits,
  uid,
  type Project,
  type RenderResult,
} from "./model";
export type SavedSound = {
  id: string;
  name: string;
  duration: number;
  layerCount: number;
  updatedAt: number;
  thumbnail: number[];
  deleted: boolean;
  category?: SoundCategory;
};
// The sounds/sound-index stores below are legacy migration backups. Application and AI
// resource writes use localSoundStorage/folderLibrary; drafts still belong to this database.
const database = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("momo-sound-forge", 4);
    request.onupgradeneeded = () => {
      for (const name of ["drafts", "sounds", "sound-index"])
        if (!request.result.objectStoreNames.contains(name))
          request.result.createObjectStore(name);
      if (!request.result.objectStoreNames.contains("draft-index")) {
        const index = request.result.createObjectStore("draft-index", {keyPath:"id"});
        const cursor = request.transaction!.objectStore("drafts").openCursor();
        cursor.onsuccess = () => {
          const row = cursor.result;
          if (!row) return;
          if (isEditorDraftId(row.key) && typeof row.value?.name === "string")
            index.put({id:row.key, name:row.value.name, updatedAt:0});
          row.continue();
        };
      }
      if (!request.result.objectStoreNames.contains("draft-edits"))
        request.result.createObjectStore("draft-edits", {autoIncrement:true});
      const heads = request.transaction!.objectStore("draft-index");
      if (!heads.indexNames.contains("revision")) heads.createIndex("revision","revision",{unique:true});
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
const completed = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? Error("Storage transaction aborted"));
  });
export function draftSummary(project: Project) {
  const region = project.loopRegion;
  return {
    count: project.inputs.length,
    duration: project.duration,
    music: project.inputs.some(layer => !!layer.player.score),
    loop: region ? region.end - region.start - region.crossfade : undefined,
  };
}
type DraftSummary = ReturnType<typeof draftSummary>;
export type EditorDraft = {id:string; name:string; updatedAt:number; summary?: DraftSummary; revision?:string; snapshotKey?:string; conflictCopy?:boolean};
export function isEditorDraftId(key: unknown): key is string {
  return typeof key === "string" && (key === "current" || /^studio-editor-[\w-]{1,70}$/.test(key));
}
type DraftEdit = {
  key:string; parent?:string; revision:string; forkKey:string; name:string; updatedAt:number; summary?:DraftSummary;
};

// Each edit already has its own durable snapshot. Advance the draft head only if
// its parent is still current. Later edits from the same tab follow that parent
// by revision, including when a preceding edit created a parallel copy.
async function applyDraftEdits(db:IDBDatabase) {
  const tx = db.transaction(["draft-edits","draft-index","drafts"],"readwrite");
  const done = completed(tx);
  const heads = tx.objectStore("draft-index"), snapshots = tx.objectStore("drafts");
  const applied = new Map<string,string>();
  const cursor = tx.objectStore("draft-edits").openCursor();
  cursor.onsuccess = () => {
    const row = cursor.result;
    if (!row) return;
    const edit:DraftEdit = row.value;
    const parent = edit.parent ? heads.index("revision").get(edit.parent) : heads.get(edit.key);
    parent.onsuccess = () => {
      const head:EditorDraft|undefined = parent.result;
      const conflict = head?.revision !== edit.parent;
      const id = conflict ? edit.forkKey : head?.id ?? edit.key;
      try {
        heads.put({id, name:edit.name, updatedAt:edit.updatedAt, revision:edit.revision, summary:edit.summary,
          snapshotKey:edit.revision, conflictCopy:conflict || !!head?.conflictCopy});
        if (head && !conflict) snapshots.delete(head.snapshotKey ?? head.id);
        row.delete();
        applied.set(edit.revision,id);
        row.continue();
      } catch { tx.abort(); }
    };
  };
  await done;
  return applied;
}
async function readDraftHead(db:IDBDatabase,key:string) {
  const tx=db.transaction(["draft-index","drafts"]);
  const done=completed(tx);
  const request=tx.objectStore("draft-index").get(key);
  let data:IDBRequest;
  request.onsuccess=()=>{data=tx.objectStore("drafts").get(request.result?.snapshotKey ?? key);};
  await done;
  return {head:request.result as EditorDraft|undefined, project:data!.result ? parseProject(data!.result) : null};
}
export async function listEditorDrafts(): Promise<EditorDraft[]> {
  const db = await database();
  try {
    await applyDraftEdits(db);
    const drafts = await new Promise<EditorDraft[]>((resolve, reject) => {
      const req = db.transaction("draft-index").objectStore("draft-index").getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return drafts.filter(d => isEditorDraftId(d?.id) && typeof d.name === "string" && Number.isFinite(d.updatedAt))
      .sort((a,b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name));
  } finally { db.close(); }
}
export async function readDraft(key = "current"): Promise<Project | null> {
  const db = await database();
  try {
    await applyDraftEdits(db);
    return (await readDraftHead(db,key)).project;
  } finally {
    db.close();
  }
}
export async function openDraftWriter(initialKey: string, possibleForks: string[] = []) {
  const db = await database();
  let key = initialKey;
  let state:Awaited<ReturnType<typeof readDraftHead>>;
  try {
    await applyDraftEdits(db);
    if (possibleForks.length) {
      const tx = db.transaction("draft-index");
      const checks = possibleForks.map(id => tx.objectStore("draft-index").getKey(id));
      await completed(tx);
      key = possibleForks.find((_,i) => checks[i].result !== undefined) ?? initialKey;
    }
    state = await readDraftHead(db,key);
  } catch(error) { db.close(); throw error; }
  let parent = state.head?.revision;
  const unsettledForks = new Set<string>();
  let previousSave = Promise.resolve(key);
  return {
    project:state.project,
    get key() { return key; },
    get possibleForks() { return [...unsettledForks].reverse(); },
    save(project:Project) {
      const revision = "rev-" + uid();
      const forkKey = "studio-editor-" + uid();
      const edit:DraftEdit = {key,parent,revision,forkKey,name:project.name,updatedAt:Date.now(),summary:draftSummary(project)};
      const document = projectDocument(project);
      // No IDB read or callback before commit. Even if pagehide tears down JS,
      // the next tab can finish this already-recorded edit and detect conflicts.
      const tx = db.transaction(["drafts","draft-edits"],"readwrite");
      let writeError: unknown;
      const recorded = completed(tx).catch(error => {
        unsettledForks.delete(forkKey);
        throw writeError ?? error;
      });
      try {
        tx.objectStore("drafts").add(document,revision);
        tx.objectStore("draft-edits").add(edit);
        tx.commit?.();
      } catch (error) {
        writeError = error;
        tx.abort();
      }
      unsettledForks.add(forkKey);
      parent = revision;
      const preceding = previousSave;
      previousSave = (async () => {
        await recorded;
        const applied = await applyDraftEdits(db);
        const priorKey = await preceding.catch(()=>key);
        let destination = applied.get(revision);
        if (!destination) {
          // Another tab applied this edit first. Only this edit could create forkKey.
          const read = db.transaction("draft-index");
          const fork = read.objectStore("draft-index").getKey(forkKey);
          await completed(read);
          destination = fork.result ? forkKey : priorKey;
        }
        key = destination;
        unsettledForks.delete(forkKey);
        return key;
      })();
      previousSave.catch(() => {
        if (parent === revision) { parent = edit.parent; previousSave = Promise.resolve(key); }
      });
      return previousSave;
    },
    close: () => db.close(),
  };
}
export async function writeDraft(project: Project, key = "current") {
  const writer = await openDraftWriter(key);
  try { await writer.save(project); }
  finally { writer.close(); }
}
export async function listSavedSounds(): Promise<SavedSound[]> {
  const db = await database();
  try {
    const items = await new Promise<SavedSound[]>((resolve, reject) => {
      const request = db
        .transaction("sound-index")
        .objectStore("sound-index")
        .getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return items.sort(
      (a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id),
    );
  } finally {
    db.close();
  }
}
export async function readSavedSound(id: string): Promise<Project> {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction("sounds").objectStore("sounds").get(id);
      request.onsuccess = () => {
        try {
          resolve(parseProject(request.result));
        } catch (error) {
          reject(error);
        }
      };
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}
export async function saveSoundToLibrary(
  source: Project,
  audio: Pick<RenderResult, "left" | "right">,
  id: string = uid(),
  category: SoundCategory = "uncategorized",
): Promise<SavedSound> {
  assertProjectLimits(source);
  const project = parseProject(projectForSave(source));
  let layerCount = 0;
  const count = (p: Project) => {
    layerCount += p.inputs.length;
    for (const layer of p.inputs)
      if (layer.player.mix) count(layer.player.mix);
  };
  count(project);
  const channels = [audio.left, audio.right];
  const thumbnail = Array.from({ length: 160 }, (_, bin) => {
    const start = Math.floor((bin * audio.left.length) / 160),
      end = Math.floor(((bin + 1) * audio.left.length) / 160);
    let peak = 0;
    for (let i = start; i < end; i++)
      for (const channel of channels)
        if (
          Number.isFinite(channel[i]) &&
          Math.abs(channel[i]) > Math.abs(peak)
        )
          peak = channel[i];
    return Math.max(-1, Math.min(1, peak));
  });
  const entry: SavedSound = {
    id,
    name: project.name,
    duration: project.duration,
    layerCount,
    updatedAt: Date.now(),
    thumbnail,
    deleted: false,
    category: SOUND_CATEGORIES.includes(category) ? category : "uncategorized",
  };
  const db = await database();
  try {
    const tx = db.transaction(["sounds", "sound-index"], "readwrite"),
      done = completed(tx);
    tx.objectStore("sounds").put(projectDocument(project), id);
    tx.objectStore("sound-index").put(entry, id);
    await done;
    return entry;
  } finally {
    db.close();
  }
}
export async function setSavedSoundDeleted(id: string, deleted: boolean) {
  const db = await database();
  try {
    const tx = db.transaction("sound-index", "readwrite"),
      done = completed(tx),
      store = tx.objectStore("sound-index"),
      request = store.get(id);
    request.onsuccess = () => {
      if (!request.result) {
        tx.abort();
        return;
      }
      store.put({ ...request.result, deleted }, id);
    };
    await done;
  } finally {
    db.close();
  }
}
export async function renameSavedSound(
  id: string,
  name: string,
  category?: SoundCategory,
) {
  const nextName = name.trim();
  if (!nextName || nextName.length > 120) throw Error("Invalid sound name");
  const db = await database();
  try {
    const tx = db.transaction(["sounds", "sound-index"], "readwrite"),
      done = completed(tx),
      sounds = tx.objectStore("sounds"),
      index = tx.objectStore("sound-index"),
      project = sounds.get(id),
      entry = index.get(id);
    let result: SavedSound;
    entry.onsuccess = () => {
      if (!entry.result || !project.result) {
        tx.abort();
        return;
      }
      result = {
        ...entry.result,
        name: nextName,
        updatedAt: Date.now(),
        ...(category && SOUND_CATEGORIES.includes(category)
          ? { category }
          : {}),
      };
      sounds.put(projectDocument({ ...parseProject(project.result), name: nextName }), id);
      index.put(result, id);
    };
    await done;
    return result!;
  } finally {
    db.close();
  }
}
export function download(data: BlobPart, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type })),
    a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export const safeFilename = (name: string) =>
  name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .slice(0, 100)
    .replace(/[. ]+$/, "") || "sound";
