import type { Project, RenderResult } from "./model";
import { audioResult, makeLoop } from "./exportAudio";
import { spectrumFrame } from "./fft";
import { resolveControls } from "./advanced";

// Estimates for comparison, not a loudness meter. Absolute measurements use
// full buffers. Spectral work is capped even on a two-minute, 16-layer mix.
const size = 2048;
const frame = spectrumFrame(size);
export const bandEdges = [0, 120, 500, 2000, 6000, 24000];
const bands = () => Array<number>(bandEdges.length - 1).fill(0);
const sum = (xs: number[]) => xs.reduce((a,b) => a+b, 0);
const ms = (samples: number, rate: number) => Math.round(1000 * samples / rate);
const db = (v: number) => Math.max(-120, Math.round(200 * Math.log10(v)) / 10);

export function matchGain(reference: RenderResult, candidate: RenderResult) {
  if (Math.min(reference.rms, candidate.rms) < 1e-6 || candidate.peak === 0) return 1;
  return Math.min(reference.rms / candidate.rms, 0.98 / candidate.peak);
}

export function matchedPair(a: RenderResult, b: RenderResult) {
  const scale = (input: RenderResult, gain: number) => gain === 1 ? input :
    audioResult(input.left.map(x => x * gain), input.right.map(x => x * gain), input.sampleRate);
  return [scale(a, Math.min(1, matchGain(b, a))), scale(b, Math.min(1, matchGain(a, b)))];
}

function energy(channel: Float32Array, offset: number, rate: number, totals?: Float64Array) {
  const {re, im} = frame(channel, offset);
  const values = bands();
  for (let i = 1, band = 0; i < size / 2; i++) {
    if (band < values.length - 1 && i * rate / size >= bandEdges[band + 1]) band++;
    const e = re[i] ** 2 + im[i] ** 2;
    values[band] += e;
    if (totals) totals[i] += e;
  }
  return values;
}

function centers(first: number, last: number, cap: number) {
  const span = Math.max(0, last - first);
  const n = Math.max(1, Math.min(cap, Math.ceil(span / (size / 2))));
  return Array.from({length: n}, (_,i) => first + Math.floor((i + 0.5) * span / n));
}

// Compare only simultaneous, audible top-level clips. Use the engine's
// processed peak channel, so pan cancellation in a mono sum cannot hide a clip.
function overlaps(result: RenderResult, project: Project) {
  const rate = result.sampleRate;
  const hasSolo = (p: Project): boolean => p.inputs.some(x => !x.muted && (x.solo || !!x.player.mix && hasSolo(x.player.mix)));
  const solo = hasSolo(project);
  const clips = resolveControls(project).inputs.flatMap(x => {
    if (x.muted || (solo && !x.solo && !(x.player.mix && hasSolo(x.player.mix)))) return [];
    const data = result.inputs[x.id];
    if (!data?.length) return [];
    const start = Math.round(x.start * rate);
    return [{id:x.id, start, end:Math.min(result.left.length, start + data.length), data}];
  });
  const hits: {ids: string[]; band: number; atMs: number; strength: number}[] = [];
  for (const [i,a] of clips.entries()) for (const b of clips.slice(i + 1)) {
    const start = Math.max(a.start,b.start), end = Math.min(a.end,b.end);
    if (end <= start) continue;
    let best = 0, band = -1, atMs = 0;
    for (const center of centers(start, end, 5)) {
      const ea = energy(a.data, center - a.start - size/2, rate);
      const eb = energy(b.data, center - b.start - size/2, rate);
      const ta = sum(ea), tb = sum(eb);
      for (let j = 0; j < ea.length; j++) {
        const weaker = Math.min(ea[j], eb[j]);
        if (ea[j] < ta * 0.42 || eb[j] < tb * 0.42 || weaker < Math.max(1, Math.max(ea[j],eb[j]) * 0.025)) continue;
        if (weaker > best) { best = weaker; band = j; atMs = ms(center,rate); }
      }
    }
    if (band >= 0) hits.push({ids:[a.id, b.id], band, atMs, strength: best});
  }
  return hits.sort((a,b) => b.strength - a.strength).slice(0,4).map(({ids,band,atMs}) => ({ids,band,atMs}));
}

export function analyzeAudio(audio: RenderResult, project?: Project) {
  const {left, right, sampleRate: rate, peak} = audio;
  const length = left.length, threshold = Math.max(0.0001, peak * 0.005);
  let first = -1, last = -1, loudest = 0, lastStrong = 0, jump = 0, jumpAt = 0;
  for (let i=0; i<length; i++) {
    const v = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    if (v >= threshold) {
      if (first < 0) first = i;
      if (v >= peak * 0.1) lastStrong = i;
      last = i;
      if (v > Math.max(Math.abs(left[loudest]), Math.abs(right[loudest]))) loudest = i;
    }
    const step = Math.max(Math.abs(left[i] - (i ? left[i-1] : 0)), Math.abs(right[i] - (i ? right[i-1] : 0)));
    if (step > jump) { jump = step; jumpAt = i; }
  }
  const total = new Float64Array(size / 2);
  if (first >= 0) {
    const points = centers(first, last + 1, 48);
    if (!points.some(p => Math.abs(p - loudest) < size/4)) points.push(loudest);
    for (const center of points) for (const channel of [left,right])
      energy(channel, center - size / 2, rate, total);
  }
  const spectrum = bands();
  let main = 0;
  for (let k=1, b=0; k<total.length; k++) {
    if (b < spectrum.length-1 && k*rate/size >= bandEdges[b+1]) b++;
    spectrum[b] += total[k];
    if (total[k]>total[main]) main=k;
  }
  const peaks: number[] = [];
  for (let k=1; k<total.length-1; k++) {
    if (total[k] > total[k-1] && total[k] >= total[k+1] && total[k] >= 0.04 * total[main]) peaks.push(k);
  }
  const totalEnergy = sum(spectrum);
  const leadingHz = peaks.sort((a,b)=>total[b]-total[a]).slice(0,3).map(k=>Math.round(k*rate/size));
  const loop = project?.loopRegion && length >= 2 ? makeLoop(audio, project.loopRegion) : null;
  const edge = (a: Float32Array) => Math.abs((a.at(-1) ?? 0) - (a[0] ?? 0));
  const seamJump = loop ? Math.max(edge(loop.left), edge(loop.right)) : null;
  const end = (x: Float32Array) => Math.max(Math.abs(x.at(-1) ?? 0), Math.abs(x.at(-2) ?? 0));
  const issues: string[] = [];
  if (first < 0) issues.push("silent");
  if (audio.sourcePeak > 1 || audio.gainReduction < 0.999) issues.push("overload");
  if (jump > 0.55) issues.push("jump");
  if (audio.tailLimited || (!loop && Math.max(end(left),end(right)) > 0.04)) issues.push("cut");
  if (seamJump !== null && seamJump > 0.04) issues.push("seam");
  const masking = project && first >= 0 ? overlaps(audio, project) : [];
  return {
    durationMs: ms(length,rate), peakDb:db(peak), rmsDb:db(audio.rms), sourcePeakDb:db(audio.sourcePeak),
    onsetMs:first<0 ? null : ms(first,rate), attackMs:first<0 ? null : ms(loudest-first,rate),
    decayMs:first<0 ? null : ms(lastStrong-loudest,rate), tailMs:first<0 ? null : ms(last-lastStrong,rate),
    trailingSilenceMs:ms(length-last-1,rate), maxJump:jump, jumpMs:ms(jumpAt,rate), seamJump,
    leadingHz, bandEdgesHz:bandEdges, bandPower:spectrum.map(v=>totalEnergy ? v/totalEnergy : 0),
    masking, issues, listeningVerified:false,
  };
}

export function compareAudio(a: ReturnType<typeof analyzeAudio>, b: ReturnType<typeof analyzeAudio>) {
  return {
    rmsChangeDb: Math.round((b.rmsDb - a.rmsDb)*10)/10,
    durationChangeMs:b.durationMs - a.durationMs,
    spectralDistance:sum(a.bandPower.map((v,i)=>Math.abs(v-b.bandPower[i])))/2,
    newIssues:b.issues.filter(issue => !a.issues.includes(issue)),
  };
}
