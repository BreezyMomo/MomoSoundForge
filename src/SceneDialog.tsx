import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@momo/workbench/react";
import { ArrowRightLeft, Gamepad2, Play, Square, Upload } from "lucide-react";
import { type AudioPlayer, type createRenderer, decodeAudioFile } from "./audio";
import { makeLoop } from "./exportAudio";
import { t } from "./i18n";
import { makeLayer, makeProject, type Project, type RenderResult } from "./model";
import { isolatedNode } from "./nodeTree";
import { AUDIO_FILE_ACCEPT } from "./resourceFileImport";
import { previewScene, sceneDefaults, sceneLimit, sceneModes, type SceneMode, type SceneSettings } from "./scenePreview";
import { Waveform } from "./Waveform";
import "./scenePreview.css";

type Props = {
  work: Project;
  audio: RenderResult;
  variants: { result: RenderResult; number: number }[];
  startWithVariants: boolean;
  matchLevels: boolean;
  renderer: ReturnType<typeof createRenderer>;
  player: AudioPlayer;
  active: string | null;
  progress: number;
  play: (audio: RenderResult, id: string) => void;
  stop: () => void;
  close: () => void;
};

const trackKey = (id: string) => "track-" + id;
const variationKey = (n: number) => "variation-" + n;

// Use the editor's sample decoder, asset limits and renderer, but keep a
// temporary background out of the library, project, history and export.
async function localBackground(file: File, player: AudioPlayer, renderer: Props["renderer"], signal: AbortSignal) {
  const { asset, duration } = await decodeAudioFile(player, file);
  signal.throwIfAborted();
  const length = Math.min(sceneLimit, Math.max(0.01, duration));
  const layer = makeLayer({
    name: asset.name, duration: length, type: "sample", assetId: asset.id,
    frequency: 440, endFrequency: 440, gain: 1, attack: 0.002, release: 0.005, decay: 0, cutoff: 22000,
  });
  const result = await renderer.render({
    ...makeProject(asset.name), duration: length, inputs: [layer], assets: { [asset.id]: asset },
  }, signal);
  return { name: asset.name, result };
}

function SceneRange({ name, value, min, max, step, label, change }: {
  name: string; value: number; min: number; max: number; step: number; label: string; change: (value: number) => void;
}) {
  return <label className="scene-slider">
    <span>{t(name)}</span>
    <input type="range" min={min} max={max} step={step} value={value} aria-label={t(name)} aria-valuetext={label}
      onChange={e => change(e.target.valueAsNumber)} />
    <strong>{label}</strong>
  </label>;
}

export function SceneDialog({ work, audio, variants, startWithVariants, matchLevels, renderer, player, active, progress, play, stop, close }: Props) {
  const [from, setFrom] = useState(startWithVariants && variants.length ? "variants" : "work");
  const [to, setTo] = useState("");
  const [settings, setSettings] = useState<SceneSettings>({
    ...sceneDefaults, mode: startWithVariants || work.duration <= 3 ? "walk" : "once",
    seed: work.seed, matchLevels,
  });
  const [local, setLocal] = useState<Record<string, { name: string; result: RenderResult }>>({});
  const [decoding, setDecoding] = useState(false);
  const [fileError, setFileError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const loading = useRef<AbortController | null>(null);
  const [sources, setSources] = useState<{ clips: RenderResult[]; bed?: RenderResult }>();
  const [error, setError] = useState("");
  const transition = settings.mode === "transition";
  const multiple = from === "variants" && variants.length > 1;
  const section = active === "scene-solo" || active === "scene-mix" ? active : "";
  const silence = () => { if (section) stop(); };
  const update = (patch: Partial<SceneSettings>) => {
    silence();
    setSettings(s => ({ ...s, ...patch }));
  };
  function modeChange(mode: SceneMode) {
    if (mode === "transition" || mode === "once") {
      if (from === "variants") setFrom(variationKey(variants[0].number));
      if (mode === "transition" && !to && from === "variants" && multiple)
        setTo(variationKey(variants[1].number));
    }
    update({ mode, ...((mode === "transition") !== transition && { backgroundGain: mode === "transition" ? 1 : 0.5 }) });
  }
  useEffect(() => () => loading.current?.abort(), []);
  async function chooseFile(file?: File) {
    if (!file) return;
    silence();
    loading.current?.abort();
    const controller = new AbortController();
    loading.current = controller;
    setFileError("");
    setDecoding(true);
    try {
      const next = await localBackground(file, player, renderer, controller.signal);
      if (!controller.signal.aborted) {
        // Loading a second track after swapping keeps the first track in A.
        const slot = from === "file-1" ? "file-2" : "file-1";
        setLocal(previous => ({ ...previous, [slot]: next }));
        setTo(slot);
      }
    } catch (e) {
      if (!controller.signal.aborted)
        setFileError(e instanceof Error && ["error.budget", "error.fileSize"].includes(e.message) ? e.message : "error.sample");
    } finally {
      if (!controller.signal.aborted) setDecoding(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    const get = async (id: string) => {
      if (id === "work") return audio;
      if (Object.hasOwn(local, id)) return local[id].result;
      const selected = variants.find(v => variationKey(v.number) === id);
      if (selected) return selected.result;
      const track = work.inputs.find(i => trackKey(i.id) === id);
      if (!track) throw Error("scene.invalid");
      return renderer.render(isolatedNode(work, { path: [], id: track.id }), controller.signal);
    };
    const background = async () => {
      if (!to) return;
      if (to === "work" && settings.repeatBackground && !transition && work.loopRegion)
        return makeLoop(audio, work.loopRegion);
      return get(to);
    };
    setError("");
    setSources(undefined);
    void Promise.all([
      from === "variants" ? variants.map(v => v.result) : get(from).then(a => [a]),
      background(),
    ]).then(([clips, bed]) => {
      if (!controller.signal.aborted) setSources({ clips, bed });
    }).catch(() => {
      if (!controller.signal.aborted) setError("scene.invalid");
    });
    return () => controller.abort();
  }, [from, to, work, audio, variants, local, renderer, settings.repeatBackground, transition]);

  const preview = useMemo(() => {
    if (!sources || (transition && !sources.bed)) return;
    try {
      return previewScene(sources.clips, settings, sources.bed);
    } catch { return null; }
  }, [sources, settings, transition]);

  const sourceOptions = <>
    <option value="work">{t("scene.work")}</option>
    {work.inputs.map((track, i) => <option key={track.id} value={trackKey(track.id)}>{t("scene.track", i + 1, track.name)}</option>)}
    {variants.map(v => <option key={v.number} value={variationKey(v.number)}>{t("variants.title", v.number)}</option>)}
    {Object.entries(local).map(([key, file]) => <option key={key} value={key}>{file.name}</option>)}
  </>;
  const data = section === "scene-solo" ? preview?.solo : preview?.audio;
  const toggle = (id: string, result?: RenderResult) => {
    if (section === id) stop();
    else if (result) play(result, id);
  };
  return <Dialog open onOpenChange={open => { if (!open) { silence(); close(); } }}>
    <DialogContent className="scene-dialog wb:max-h-[calc(100dvh-2rem)] wb:overflow-y-auto">
      <DialogHeader>
        <DialogTitle><Gamepad2 aria-hidden="true" size={20} />{t("scene.title")}</DialogTitle>
        <DialogDescription>{t("scene.help", sceneLimit)}</DialogDescription>
      </DialogHeader>
      <div className="scene-modes" role="group" aria-label={t("scene.mode")}>
        {sceneModes.map(mode => <Button size="sm" key={mode} aria-pressed={settings.mode === mode}
          variant={settings.mode === mode ? "secondary" : "outline"} onClick={() => modeChange(mode)}>{t("scene.mode." + mode)}</Button>)}
      </div>
      {settings.mode === "custom" && <div className="scene-settings">
        <SceneRange name="scene.rate" min={1} max={20} step={0.5} value={settings.rate} label={String(settings.rate)} change={rate => update({rate})} />
        <SceneRange name="scene.repeats" min={1} max={12} step={1} value={settings.repeats} label={String(settings.repeats)} change={repeats => update({repeats})} />
      </div>}
      <div className="scene-sources">
        <label>{t(transition ? "scene.from" : "scene.trigger")}
          <select value={from} disabled={decoding} onChange={e => { silence(); setFrom(e.target.value); }}>
            {!transition && settings.mode !== "once" && variants.length > 0 &&
              <option value="variants">{t("scene.chosen", variants.length)}</option>}
            {sourceOptions}
          </select>
        </label>
        <Button variant="ghost" size="icon-sm" title={t("scene.swap")} aria-label={t("scene.swap")}
          disabled={decoding || !to || from === "variants"} onClick={() => { silence(); setFrom(to); setTo(from); }}>
          <ArrowRightLeft aria-hidden="true" />
        </Button>
        <label>{t(transition ? "scene.to" : "scene.bed")}
          <select value={to} disabled={decoding} onChange={e => { silence(); setTo(e.target.value); }}>
            <option value="">{t(transition ? "scene.select" : "scene.none")}</option>
            {sourceOptions}
          </select>
        </label>
      </div>
      <div className="scene-actions">
        <input type="file" hidden accept={AUDIO_FILE_ACCEPT} ref={input}
          onChange={e => { void chooseFile(e.target.files?.[0]); e.target.value = ""; }} />
        <Button variant="outline" size="sm" disabled={decoding} onClick={() => input.current?.click()}>
          <Upload aria-hidden="true" />{t(decoding ? "scene.loading" : "scene.file")}
        </Button>
        {to && !transition && <label className="check-field"><input type="checkbox" checked={settings.repeatBackground}
          onChange={e => update({repeatBackground:e.target.checked})} />{t(to === "work" && work.loopRegion ? "scene.repeatRegion" : "scene.repeat")}</label>}
        {multiple && <label className="check-field" title={t("scene.levelHelp")}><input type="checkbox" checked={settings.matchLevels}
          onChange={e => update({matchLevels:e.target.checked})} />{t("scene.match")}</label>}
      </div>
      {fileError && <div role="alert">{t(fileError)}</div>}
      {(to || transition) && <div className="scene-settings">
        {to && <SceneRange name={transition ? "scene.destinationGain" : "scene.bedGain"} min={0} max={100} step={1}
          value={Math.round(settings.backgroundGain * 100)} label={Math.round(settings.backgroundGain * 100) + "%"}
          change={gain => update({backgroundGain:gain / 100})} />}
        {transition && <SceneRange name="scene.fade" min={0} max={3} step={0.1} value={settings.crossfade}
          label={t("range.seconds", settings.crossfade)} change={crossfade => update({crossfade})} />}
      </div>}
      <div className="scene-monitor">
        <div className="scene-wave">
          <Waveform data={data?.left} right={data?.right} progress={section ? progress : 0} label={t("scene.title")} />
          {preview && data && (transition ? [preview.switchAt, preview.switchAt + preview.overlap] : preview.at).map((frame, i) =>
            <i key={i} aria-hidden="true" style={{ left: (frame / data.left.length * 100) + "%" }} />)}
        </div>
        <div role="status">
          {error || preview === null ? t("scene.invalid") : transition && !to ? t("scene.select") : !data || !preview ? t("scene.loading") :
            <>
              <span>{t("range.seconds", Number((data.left.length / data.sampleRate).toFixed(2)))} · {transition
                ? t("scene.overlap", Number((preview.switchAt / data.sampleRate).toFixed(2)), Number((preview.overlap / data.sampleRate).toFixed(2)))
                : t("scene.hits", preview.order.length)}
                {preview.limited && " · " + t("scene.limited")}</span>
              {multiple && <span>{t("scene.order", preview.order.map(i => variants[i]?.number).join(" → "))}</span>}
              {data.peak === 0 && <span>{t("pro.silentWarning")}</span>}
              {data.gainReduction < 1 && <strong>{t("scene.reduction", (-20 * Math.log10(data.gainReduction)).toFixed(1))}</strong>}
            </>}
        </div>
      </div>
      <div className="scene-actions scene-listen">
        {preview?.solo && <Button variant="outline" disabled={decoding} aria-pressed={section === "scene-solo"}
          onClick={() => toggle("scene-solo", preview.solo)}>
          {section === "scene-solo" ? <Square aria-hidden="true" /> : <Play aria-hidden="true" />}
          {t(section === "scene-solo" ? "action.stop" : "scene.solo")}
        </Button>}
        <Button disabled={!preview || decoding} aria-pressed={section === "scene-mix"}
          onClick={() => toggle("scene-mix", preview?.audio)}>
          {section === "scene-mix" ? <Square aria-hidden="true" /> : <Play aria-hidden="true" />}
          {t(section === "scene-mix" ? "action.stop" : "scene.play")}
        </Button>
      </div>
    </DialogContent>
  </Dialog>;
}
