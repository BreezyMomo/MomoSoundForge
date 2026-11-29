import { osc } from "./osc";
import { scProgram, scVoices } from "./program";
import { compileAuthoredSynth } from "./authoredSynth";
export const MAX_AUTHORED_DEFS = 64;

// Offline host for the pinned Clockwork/scsynth C ABI. The worker and the CLI drive
// the same engine clock in exact 128-frame blocks, independently of wall time.
export const SC_BLOCK = 128;
const MB = 1024 * 1024;
const NTP_START = 2208988800;
const SCRATCH_BYTES = 8192;
type Exports = Record<string, (...args: number[]) => number>;
let module: WebAssembly.Module | undefined;
let loading: Promise<void> | undefined;
let engine: ReturnType<typeof openEngine> | undefined;

export async function prepareScEngine(load: () => Promise<ArrayBuffer>) {
  if (module) return;
  loading ??= load()
    .then((bytes) => WebAssembly.compile(bytes))
    .then((m) => {
      module = m;
    })
    .catch(() => {
      loading = undefined;
      throw Error("error.scRuntime");
    });
  await loading;
}

function openEngine(sampleRate: number) {
  if (!module) throw Error("error.scRuntime");
  const memory = new WebAssembly.Memory({
    initial: 1088,
    maximum: 1088,
    shared: true,
  });
  const view = new DataView(memory.buffer);
  let frame = 0;
  const noop = () => 0;
  const env = {
    memory,
    emscripten_notify_memory_growth: noop,
    _emscripten_thread_set_strongref: noop,
    emscripten_exit_with_live_runtime: noop,
    _emscripten_notify_mailbox_postmessage: noop,
    emscripten_check_blocking_allowed: noop,
    _emscripten_receive_on_main_thread_js: noop,
    _emscripten_init_main_thread_js: noop,
    _emscripten_thread_mailbox_await: noop,
    _emscripten_thread_cleanup: noop,
    __syscall_getcwd: () => -52,
  };
  const wasi = {
    clock_time_get: (_id: number, _precision: bigint, ptr: number) => {
      view.setBigUint64(
        ptr,
        BigInt(Math.round((frame / sampleRate) * 1e9)),
        true,
      );
      return 0;
    },
    environ_sizes_get: (count: number, size: number) => {
      view.setUint32(count, 0, true);
      view.setUint32(size, 0, true);
      return 0;
    },
    environ_get: noop,
    fd_close: noop,
    fd_seek: noop,
    fd_write: (_fd: number, iov: number, count: number, result: number) => {
      let written = 0;
      for (let i = 0; i < count; i++)
        written += view.getUint32(iov + 8 * i + 4, true);
      view.setUint32(result, written, true);
      return 0;
    },
    proc_exit: () => {
      throw Error("error.scRuntime");
    },
  };
  const instance = new WebAssembly.Instance(module, {
    env,
    wasi_snapshot_preview1: wasi,
  });
  const api = instance.exports as unknown as Exports;
  if (!api.clockwork_memory_claim(32 * MB)) throw Error("error.scRuntime");
  const base = api.get_arena_base();
  const header = new Uint32Array(memory.buffer, base, 16);
  if (header[0] !== 1129791826 || header[1] !== 2 || header[11] !== 64)
    throw Error("error.scVersion");
  // Arena v2 publishes a directory of 64-byte region descriptors after the area table.
  const entries = new Uint32Array(memory.buffer, base + 448, header[10] * 16);
  const graphCapacity = 2 ** Math.ceil(Math.log2(scVoices.length + MAX_AUTHORED_DEFS + 1));
  const config = new TextEncoder().encode(
    `numBuffers=4\nmaxNodes=512\nmaxGraphDefs=${graphCapacity}\nmaxWireBufs=128\nnumAudioBusChannels=16\nnumControlBusChannels=32\nrealTimeMemorySize=4096\nnumRGens=64\nrandomSeed=1\nloadGraphDefs=0\nverbosity=0\n\0`,
  );
  let configured = false;
  for (let i = 0; i < entries.length; i += 16) {
    if (entries[i] !== 15) continue; // GUEST_CONFIG
    if (entries[i + 2] < config.length) throw Error("error.scVersion");
    new Uint8Array(memory.buffer, base + entries[i + 1], config.length).set(
      config,
    );
    configured = true;
    break;
  }
  if (!configured) throw Error("error.scVersion");
  const core = api.clockwork_core_held() || api.clockwork_core_new(0);
  api.clockwork_init(
    core,
    sampleRate,
    0,
    0,
    2,
    0,
    64 * MB,
    0,
    0,
    0,
    32 * MB,
    64 * MB,
    4 * MB,
    60 * MB,
    4 * MB,
  );
  const bootError = api.clockwork_boot_error(core);
  if (bootError && view.getUint8(bootError)) throw Error("error.scRuntime");
  api.clockwork_audio_starts(core, NTP_START, 0);
  const clock = api.clockwork_worklet_alloc(56);
  const scratch = api.clockwork_worklet_alloc(SCRATCH_BYTES);
  const client = api.clockwork_client_open_memory(base, header[4], scratch);
  if (
    !client ||
    !clock ||
    !scratch ||
    api.clockwork_block_size(core) !== SC_BLOCK
  )
    throw Error("error.scRuntime");
  new Uint8Array(memory.buffer, clock, 56).fill(0);
  view.setUint32(clock, 56, true);
  function send(message: Uint8Array) {
    if (message.length > SCRATCH_BYTES) throw Error("error.scRuntime");
    new Uint8Array(memory.buffer, scratch, message.length).set(message);
    if (api.clockwork_client_send(client, scratch, message.length, 0) !== 0)
      throw Error("error.scRuntime");
  }
  function tick() {
    view.setBigUint64(clock + 8, BigInt(frame), true);
    view.setFloat64(clock + 16, NTP_START + frame / sampleRate, true);
    if (api.clockwork_tick(core, clock, 2, 0) !== 1)
      throw Error("error.scRuntime");
    frame += SC_BLOCK;
  }
  for (const voice of scVoices) {
    send(
      osc(
        "/d_recv",
        Uint8Array.from(atob(scProgram(voice).synthDef), (c) =>
          c.charCodeAt(0),
        ),
      ),
    );
    tick();
  }
  const stereo = new Float32Array(
    memory.buffer,
    api.clockwork_audio_out(core),
    SC_BLOCK * 2,
  );
  return { sampleRate, send, tick, stereo };
}

export type ScEvent = { frame: number; message: Uint8Array };
export function mixScEvents(
  events: ScEvent[],
  sampleRate: number,
  left: Float32Array,
  right: Float32Array,
  sources: ReadonlyMap<string,string>,
) {
  if (!events.length) return;
  try {
    if (engine?.sampleRate !== sampleRate) engine = openEngine(sampleRate);
    const dsp = engine;
    // Clear the previous phrase, including held notes cut off at the project boundary.
    dsp.send(osc("/g_freeAll", 0));
    dsp.tick();
    // Slot names only apply to this performance. Equal user names may have different graphs.
    for (const [source, slot] of sources) {
      dsp.send(osc("/d_recv",compileAuthoredSynth(source).graph.bytes(slot)));
      dsp.tick();
    }
    events.sort((a, b) => a.frame - b.frame);
    let event = 0;
    for (let at = 0; at < left.length; at += SC_BLOCK) {
      while (event < events.length && events[event].frame <= at)
        dsp.send(events[event++].message);
      dsp.tick();
      const count = Math.min(SC_BLOCK, left.length - at);
      for (let n = 0; n < count; n++) {
        if (sources.size && (!Number.isFinite(dsp.stereo[n]) || !Number.isFinite(dsp.stereo[SC_BLOCK+n])))
          throw Error("error.scSignal");
        left[at + n] += dsp.stereo[n];
        right[at + n] += dsp.stereo[SC_BLOCK + n];
      }
    }
  } catch (error) {
    engine = undefined;
    if (error instanceof Error && error.message.startsWith("error.sc"))
      throw error;
    throw Error("error.scRuntime", { cause: error });
  }
}
