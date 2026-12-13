import type { ReactNode } from "react";
import { AudioLines, ChevronLeft, ChevronRight } from "lucide-react";
import type { RenderResult } from "./model";
import type { LoopRegion } from "./advanced";
import { t } from "./i18n";
import { barSeconds } from "./barSnap";
import { loopDurationSeconds } from "./exportAudio";
import { shiftLoopBar } from "./loopBars";
import "./mix-overview.css";

export function BarPosition({ tempo, duration, position, onSeek }: {
  tempo: number; duration: number; position: number; onSeek: (time: number) => void;
}) {
  const step = barSeconds(tempo);
  const beat = Math.floor(Math.max(0, Math.min(position, duration - 1e-8)) / step * 4 + 1e-10);
  const bar = Math.floor(beat / 4);
  return <div className="bar-position">
    <button type="button" disabled={!bar} aria-label={t("track.previousBar")}
      onClick={() => onSeek((bar - 1) * step)}><ChevronLeft size={13} /></button>
    <span>{t("track.barBeat", bar + 1, beat % 4 + 1)}</span>
    <button type="button" disabled={(bar + 1) * step >= duration} aria-label={t("track.nextBar")}
      onClick={() => onSeek((bar + 1) * step)}><ChevronRight size={13} /></button>
  </div>;
}

// Peak in the short window at the cursor, taken from the same render as the waveform.
// The bars use a -48 to 0 dBFS scale and do not depend on monitor volume.
function meter(samples: Float32Array, frame: number, length: number) {
  const first = Math.max(0, Math.min(frame - Math.floor(length / 2), samples.length - length));
  const last = Math.min(samples.length, first + length);
  let level = 0;
  for (let i = first; i < last; i++) level = Math.max(level, Math.abs(samples[i]));
  return Math.max(0, Math.min(100, 100 + 20 * Math.log10(level) * 100 / 48));
}

export function MasterTrack({ audio, position, label, status, children }: {
  audio?: RenderResult | null; position: number; label: string; status: string; children: ReactNode;
}) {
  const frame = Math.floor(position * (audio?.sampleRate ?? 0));
  const length = Math.ceil(.04 * (audio?.sampleRate ?? 0));
  return <div className="tree-row master-track">
    <div className="tree-frozen-identity master-label">
      <div className="master-caption">
        <AudioLines size={15} aria-hidden="true" />
        <strong title={label}>{label}</strong><span title={status}>{status}</span>
      </div>
      <div className="master-levels" aria-hidden="true">
        {[audio?.left, audio?.right].map((channel, i) => (
          <div key={i}><i style={{ width: (channel ? meter(channel, frame, length) : 0) + "%" }} /></div>
        ))}
      </div>
    </div>
    {children}
  </div>;
}

export function LoopOverview({ region, duration, tempo, onChange, children }: {
  region: LoopRegion; duration: number; tempo?: number; onChange: (region: LoopRegion) => void; children: ReactNode;
}) {
  const shift = (direction: -1 | 1) => {
    const key = direction === -1 ? "track.moveEarlier" : "track.moveLater";
    const target = tempo && shiftLoopBar(region, duration, tempo, direction);
    return <button type="button" aria-label={t(key)} title={t(key)} disabled={!target}
      onClick={() => target && onChange(target)}>
      {direction === -1 ? <ChevronLeft size={15} /> : <ChevronRight size={15} />}
    </button>;
  };
  return <div className="loop-overview">
    <div className="loop-bounds">
      <span>{t("pro.loopStart")} <b>{region.start.toFixed(3)} s</b></span>
      <span>{t("pro.loopEnd")} <b>{region.end.toFixed(3)} s</b></span>
      <div>{tempo && shift(-1)}<span>{t("range.cycle", Number(loopDurationSeconds(region).toFixed(3)))}</span>{tempo && shift(1)}</div>
    </div>
    {children}
  </div>;
}
