import type { Project } from "../model";

// The approved SoundFont auditions were rendered at this rate, including their release envelopes.
export const SOUND_FONT_RATE = 44100;
type Event = { frame: number; channel: number; key: number; velocity: number };
export type SoundFontNote = { key: number; start: number; end: number; velocity: number };
type Api = {
  memory: WebAssembly.Memory; _initialize: () => void;
  malloc: (size: number) => number; free: (ptr: number) => void;
  momo_sf_open: (bytes: number, size: number, bank: number, program: number) => number;
  momo_sf_close: (handle: number) => void;
  momo_sf_note: (handle: number, channel: number, key: number, velocity: number) => void;
  momo_sf_write: (handle: number, samples: number, data: number) => number;
};
let compiled: Promise<WebAssembly.Module> | undefined;
let ready: WebAssembly.Module | undefined;
export async function prepareSoundFontEngine(load: () => Promise<ArrayBuffer>) {
  compiled ??= load().then(bytes => WebAssembly.compile(bytes)).catch(error => { compiled = undefined; throw error; });
  ready = await compiled;
}
export function usesSoundFont(project: Project): boolean {
  return project.inputs.some(({player}) => player.score?.instruments.some(i => i.soundFont) ||
    (player.mix && usesSoundFont(player.mix)));
}

function createRuntime(): Api {
  if (!ready) throw Error("error.soundFontRuntime");
  let api: Api;
  const empty = () => 0;
  const wasi = {
    proc_exit: () => { throw Error("error.soundFontRuntime"); },
    fd_close: empty, fd_seek: () => 8, fd_read: () => 8,
    fd_write: (fd: number, iov: number, count: number, result: number) => {
      const view = new DataView(api.memory.buffer);
      let size = 0;
      for (let i=0; i<count; i++) size += view.getUint32(iov+i*8+4,true);
      view.setUint32(result,size,true); return 0;
    },
    environ_sizes_get: (n: number, size: number) => {
      const view = new DataView(api.memory.buffer); view.setUint32(n,0,true); view.setUint32(size,0,true); return 0;
    },
    environ_get: empty,
    clock_time_get: (_id: number, _precision: bigint, time: number) => {
      new DataView(api.memory.buffer).setBigUint64(time,0n,true); return 0;
    },
  };
  const instance = new WebAssembly.Instance(ready, { env: { emscripten_notify_memory_growth:empty }, wasi_snapshot_preview1:wasi });
  api = instance.exports as unknown as Api;
  api._initialize();
  return api;
}

function midiEvents(notes: SoundFontNote[]): Event[] {
  // Retriggered unisons use separate channels so an older gate cannot silence a new note.
  const used = Array.from({length:16},() => new Int32Array(128));
  const events: Event[] = [];
  for (const n of [...notes].sort((a,b) => a.start - b.start)) {
    const channel = used.findIndex((until, i) => i !== 9 && until[n.key] <= n.start);
    if (channel < 0) throw Error("error.renderBudget");
    used[channel][n.key] = n.end;
    events.push({frame:n.start,channel,key:n.key,velocity:n.velocity},
      {frame:n.end,channel,key:n.key,velocity:0});
  }
  return events.sort((a,b) => a.frame-b.frame || Number(a.velocity!==0)-Number(b.velocity!==0) || a.key-b.key || a.velocity-b.velocity || a.channel-b.channel);
}

export function renderSoundFont(font: Uint8Array, bank: number, program: number, notes: SoundFontNote[], frames: number): Int16Array {
  if (!Number.isSafeInteger(frames) || frames < 0 || frames > 8_000_000) throw Error("error.renderBudget");
  const api = createRuntime();
  const data = api.malloc(font.length);
  const block = 8192;
  const scratch = api.malloc(block*4);
  let handle = 0;
  try {
    if (!(data && scratch)) throw Error("error.renderBudget");
    new Uint8Array(api.memory.buffer,data,font.length).set(font);
    handle = api.momo_sf_open(data,font.length,bank,program);
    if (!handle) throw Error("error.soundFontRuntime");
    const output = new Int16Array(frames*2);
    let position = 0;
    function writeTo(end: number) {
      while (position < end) {
        const n = Math.min(block,end-position);
        if (api.momo_sf_write(handle,n,scratch) !== 0) throw Error("error.soundFontRuntime");
        output.set(new Int16Array(api.memory.buffer,scratch,n*2),position*2);
        position += n;
      }
    }
    for (const e of midiEvents(notes)) {
      if (e.frame >= frames) break;
      writeTo(e.frame);
      api.momo_sf_note(handle,e.channel,e.key,e.velocity);
    }
    writeTo(frames);
    return output;
  } finally {
    if (handle) api.momo_sf_close(handle);
    api.free(scratch); api.free(data);
  }
}
