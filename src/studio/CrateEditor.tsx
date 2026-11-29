import { useEffect, useMemo, useRef, useState } from "react";
import {
  AudioLines,
  Check,
  ChevronRight,
  Download,
  Layers3,
  LockKeyhole,
  Play,
  Repeat2,
  Save,
  Shuffle,
  SlidersHorizontal,
  Square,
  Volume2,
} from "lucide-react";
import JSZip from "jszip";
import { Button } from "@momo/workbench/react";
import { Waveform } from "../Waveform";
import { encodeWav } from "../engine";
import { t } from "../i18n";
import { createLayerPreviewProject } from "../model";
import { packProject } from "../resourcePackage";
import { download, safeFilename } from "../storage";
import {
  crateDuration,
  crateProject,
  partIds,
  variants,
  type Crate,
  type Ground,
} from "./crate";
import type { CrateWork } from "./sessions";
import { useRendered, useStudioAudio } from "./useStudioAudio";

const names = ["studio.current", "studio.a", "studio.b"];
type Props = {
  work: CrateWork;
  change: (work: CrateWork) => void;
  report: (key: string) => void;
};
export default function CrateEditor({ work, change, report }: Props) {
  const c = work.current;
  const currentProject = useMemo(() => crateProject(c, "Crate"), [c]);
  const candidates = useMemo(() => variants(c, work.batch), [c, work.batch]);
  const alternatives = useMemo(
    () => candidates.map((v) => crateProject(v, "Crate")),
    [candidates],
  );
  const projects = [currentProject, ...alternatives];
  const original = useMemo(
    () => crateProject(work.original, work.name),
    [work.original, work.name],
  );
  const audio = useStudioAudio(report),
    canVary = c.filled || !c.locked;
  const main = useRendered(audio.renderer, projects[0], report);
  const a = useRendered(audio.renderer, canVary ? projects[1] : null, report);
  const b = useRendered(audio.renderer, canVary ? projects[2] : null, report);
  const results = [main, a, b];
  const [chosen, select] = useState([true, true, true]),
    [busy, setBusy] = useState(false),
    [editLayers, setEditLayers] = useState(false);
  const past = useRef<CrateWork[]>([]),
    future = useRef<CrateWork[]>([]),
    sliding = useRef(false);
  function commit(next: CrateWork, group = false) {
    if (!group || !sliding.current)
      past.current = [...past.current.slice(-49), work];
    sliding.current = group;
    future.current = [];
    audio.stop();
    change(next);
  }
  function update(patch: Partial<Crate>, group = false) {
    commit({ ...work, current: { ...c, ...patch } }, group);
  }
  function undo(redo = false) {
    const from = redo ? future : past,
      to = redo ? past : future,
      next = from.current.pop();
    if (next) {
      to.current.push(work);
      audio.stop();
      change(next);
    }
    sliding.current = false;
  }
  async function save() {
    setBusy(true);
    try {
      const bytes = await packProject({ ...currentProject, name: work.name });
      download(
        new Uint8Array(bytes).buffer,
        safeFilename(work.name) + ".soundforge",
        "application/octet-stream",
      );
      report("studio.savedFile");
    } catch {
      report("error.project");
    } finally {
      setBusy(false);
    }
  }
  async function exportGroup() {
    setBusy(true);
    try {
      const zip = new JSZip();
      for (const [i, r] of results.entries())
        if (chosen[i] && r)
          zip.file(
            safeFilename(work.name) + "_0" + (i + 1) + ".wav",
            encodeWav(r),
          );
      download(
        await zip.generateAsync({ type: "arraybuffer" }),
        safeFilename(work.name) + ".zip",
        "application/zip",
      );
      report("studio.downloaded");
    } catch {
      report("error.render");
    } finally {
      setBusy(false);
    }
  }
  function auditionCurrent(repeat = false, retrigger = false) {
    if (main)
      void audio.audition(repeat ? "repeat" : "mix", main, repeat, retrigger);
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (
        /INPUT|SELECT|TEXTAREA|BUTTON/.test(target.tagName) ||
        target.isContentEditable ||
        e.altKey
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) auditionCurrent(false, true);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo(e.shiftKey);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const auditionIndex =
    audio.playing === "v1" ? 1 : audio.playing === "v2" ? 2 : 0;
  const displayed = audio.playing ? audio.audible : main;
  const part = partIds.find((id) => id === audio.playing);
  const shownName = part
    ? t("studio.solo", t("studio." + part))
    : audio.playing === "original"
      ? t("studio.original")
      : auditionIndex
        ? t(names[auditionIndex])
        : t("studio.stereo");
  const chip = (label: string, active: boolean, fn: () => void) => (
    <button key={label} aria-pressed={active} className="sf-chip" onClick={fn}>
      {t("studio." + label)}
    </button>
  );
  return (
    <div className="sf-editor">
      <div className="sf-tools">
        <button disabled={!past.current.length} onClick={() => undo()}>
          {t("action.undo")}
        </button>
        <button disabled={!future.current.length} onClick={() => undo(true)}>
          {t("action.redo")}
        </button>
        <button
          aria-pressed={audio.playing === "original"}
          onClick={() => void audio.audition("original", original)}
        >
          {t("studio.compare")}
        </button>
        <button disabled={busy} onClick={() => void save()}>
          <Save />
          {t("studio.save")}
        </button>
        <Button
          className="sf-primary"
          disabled={!main || busy}
          onClick={() => {
            if (main) {
              download(
                encodeWav(main),
                safeFilename(work.name) + ".wav",
                "audio/wav",
              );
              report("studio.downloaded");
            }
          }}
        >
          <Download />
          {t("studio.export")}
        </Button>
      </div>
      <div className="sf-worktitle">
        <div>
          <small>
            {t("studio.home")} <ChevronRight />
            {t("studio.sfx")}
          </small>
          <input
            className="sf-workname"
            aria-label={t("studio.name")}
            key={work.id + "-" + work.name}
            defaultValue={work.name}
            maxLength={100}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            onBlur={(e) => {
              const name = e.target.value.trim();
              if (name && name !== work.name) commit({ ...work, name });
              else e.target.value = work.name;
            }}
          />
        </div>
        <small>
          <AudioLines />
          {t("studio.single")} · 1.20 {t("studio.sec")}
        </small>
      </div>
      <div className="sf-grid">
        <div className="sf-stack">
          <section className="sf-panel">
            <div className="sf-panelhead">
              <h2>
                <AudioLines />
                {t("studio.listen")}
              </h2>
              <small aria-live="polite">
                {displayed ? shownName : t("studio.rendering")}
              </small>
            </div>
            <div className="sf-sound">
              <div className="sf-object sf-wood" />
              <div className="sf-plot">
                <div className="sf-wavebox">
                  <Waveform
                    data={displayed?.left}
                    right={displayed?.right}
                    color="#c9a9e9"
                    label={t("studio.listen")}
                  />
                  {audio.playing && (
                    <i
                      style={{
                        left:
                          Math.min(
                            100,
                            (100 * audio.position) / crateDuration,
                          ) + "%",
                      }}
                    />
                  )}
                </div>
                <div className="sf-ticks">
                  {["0.0", "0.3", "0.6", "0.9", "1.2 s"].map((s) => (
                    <span key={s}>{s}</span>
                  ))}
                </div>
              </div>
            </div>
            <div className="sf-transport">
              <Button
                className="sf-primary"
                disabled={!main}
                onClick={() => auditionCurrent()}
              >
                {audio.playing === "mix" ? <Square /> : <Play />}
                {t(audio.playing === "mix" ? "studio.stop" : "studio.play")}
              </Button>
              <button
                disabled={!main}
                aria-pressed={audio.playing === "repeat"}
                onClick={() => auditionCurrent(true)}
              >
                <Repeat2 />
                {t("studio.repeat")}
              </button>
              <code>{audio.position.toFixed(2)} / 1.20 s</code>
            </div>
          </section>
          <section className="sf-panel">
            <div className="sf-panelhead">
              <h2>
                <Layers3 />
                {t("studio.layers")}
              </h2>
              <button
                aria-expanded={editLayers}
                onClick={() => setEditLayers(!editLayers)}
              >
                {t("studio.editLayers")} {editLayers ? "▴" : "▾"}
              </button>
            </div>
            {partIds.map((id) => (
              <div key={id} className={"sf-part " + id}>
                <i />
                <b>{t("studio." + id)}</b>
                <small>{t("studio." + id + "Hint")}</small>
                {editLayers ? (
                  <label className="sf-level">
                    <input
                      type="range"
                      aria-label={t("studio.layerLevel", t("studio." + id))}
                      min="0"
                      max="150"
                      value={Math.round(c.levels[id] * 100)}
                      onPointerUp={() => {
                        sliding.current = false;
                      }}
                      onKeyUp={() => {
                        sliding.current = false;
                      }}
                      onBlur={() => {
                        sliding.current = false;
                      }}
                      onChange={(e) =>
                        update(
                          {
                            levels: {
                              ...c.levels,
                              [id]: Number(e.target.value) / 100,
                            },
                          },
                          true,
                        )
                      }
                    />
                    <output>{Math.round(c.levels[id] * 100)}%</output>
                  </label>
                ) : (
                  <Waveform
                    data={
                      id === "parts" && !c.filled
                        ? undefined
                        : main?.inputs["crate-" + id]
                    }
                    color={
                      id === "body"
                        ? "#9dbdac"
                        : id === "parts"
                          ? "#d3a782"
                          : "#bea2d9"
                    }
                    label={t("studio." + id)}
                  />
                )}
                <button
                  disabled={id === "parts" && !c.filled}
                  aria-pressed={audio.playing === id}
                  aria-label={t("studio.solo", t("studio." + id))}
                  onClick={() =>
                    void audio.audition(
                      id,
                      createLayerPreviewProject(projects[0], "crate-" + id),
                    )
                  }
                >
                  <Volume2 />
                </button>
              </div>
            ))}
          </section>
          <section className="sf-panel">
            <div className="sf-panelhead">
              <h2>
                <Shuffle />
                {t("studio.variants")}
              </h2>
              <button
                disabled={!canVary}
                onClick={() => commit({ ...work, batch: work.batch + 1 })}
              >
                <Shuffle />
                {t(c.locked ? "studio.shuffleParts" : "studio.shuffle")}
              </button>
            </div>
            {!canVary ? (
              <p>{t("studio.noVariants")}</p>
            ) : (
              <>
                <div className="sf-variants">
                  {results.map((r, i) => (
                    <div
                      key={i}
                      className={"sf-variant " + (i === 0 ? "current" : "")}
                    >
                      <button
                        className="sf-vplay"
                        disabled={!r}
                        aria-label={t("studio.preview", t(names[i]))}
                        aria-pressed={audio.playing === "v" + i}
                        onClick={() => r && void audio.audition("v" + i, r)}
                      >
                        <strong>{t(names[i])}</strong>
                        {audio.playing === "v" + i ? <Square /> : <Play />}
                      </button>
                      <Waveform
                        data={r?.left}
                        right={r?.right}
                        color="#ba9ad2"
                        label={t(names[i])}
                      />
                      <div className="sf-choice">
                        <label>
                          <input
                            type="checkbox"
                            aria-label={t("studio.include", t(names[i]))}
                            checked={chosen[i]}
                            onChange={() =>
                              select((prev) =>
                                prev.map((v, j) => (i === j ? !v : v)),
                              )
                            }
                          />
                          {t("studio.inGroup")}
                        </label>
                        {i > 0 ? (
                          <button
                            disabled={!r}
                            onClick={() =>
                              commit({
                                ...work,
                                current: candidates[i - 1],
                                batch: 0,
                              })
                            }
                          >
                            <Check />
                            {t("studio.adopt")}
                          </button>
                        ) : (
                          <Check />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <button
                  className="sf-zip"
                  disabled={
                    busy ||
                    !chosen.some(Boolean) ||
                    results.some((r, i) => chosen[i] && !r)
                  }
                  onClick={() => void exportGroup()}
                >
                  <Download />
                  {t("studio.group")}
                </button>
              </>
            )}
          </section>
        </div>
        <aside className="sf-panel sf-props">
          <h2>
            <SlidersHorizontal />
            {t("studio.controls")}
          </h2>
          <div className="sf-field">
            <label htmlFor="crate-force">
              {t("studio.force")}
              <output>{c.force}%</output>
            </label>
            <input
              id="crate-force"
              type="range"
              min="0"
              max="100"
              value={c.force}
              onPointerDown={() => {
                sliding.current = false;
              }}
              onPointerUp={() => {
                sliding.current = false;
              }}
              onKeyUp={() => {
                sliding.current = false;
              }}
              onBlur={() => {
                sliding.current = false;
              }}
              onChange={(e) => update({ force: Number(e.target.value) }, true)}
            />
            <div className="sf-ticks">
              <span>{t("studio.light")}</span>
              <span>{t("studio.heavy")}</span>
            </div>
          </div>
          <div className="sf-field">
            <h3>{t("studio.inside")}</h3>
            {chip("unfilled", !c.filled, () => {
              if (c.filled) update({ filled: false });
            })}
            {chip("filled", c.filled, () => {
              if (!c.filled) update({ filled: true });
            })}
          </div>
          <div className="sf-field">
            <h3>{t("studio.ground")}</h3>
            {(["wood", "stone", "earth"] as Ground[]).map((g) =>
              chip(g, c.ground === g, () => {
                if (c.ground !== g) update({ ground: g });
              }),
            )}
          </div>
          <div className="sf-field">
            <label>
              <span>
                <LockKeyhole />
                {t("studio.lock")}
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={c.locked}
                onChange={(e) => update({ locked: e.target.checked })}
              />
            </label>
            <p>{t("studio.lockHint")}</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
