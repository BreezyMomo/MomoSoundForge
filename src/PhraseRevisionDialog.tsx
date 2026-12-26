import { useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, Dialog, DialogContent, DialogTitle } from "@momo/workbench/react";
import { Check, Play, Square } from "lucide-react";
import { t, useLanguage } from "./i18n";
import type { Project } from "./model";
import { modelMessage } from "./ModelSettings";
import { MusicContext } from "./studio/musicExchange";
import { useStudioAudio } from "./studio/useStudioAudio";
import { auditionExcerpt, listenToTrack, trackInMix } from "./editAudition";
import { readPhrase } from "./phraseRevision";
import { acceptPhraseTake, localPhraseTake, phraseBrief, type PhraseTake, type Revision } from "./phraseTakes";

export function PhraseRevisionDialog({ revision, onApply, onClose }: {
  revision: Revision; onApply: (project: Project) => void; onClose: () => void;
}) {
  const bridge = useContext(MusicContext)!;
  const language = useLanguage();
  const { base, range, playback } = revision;
  const source = useMemo(() => readPhrase(base, range), [base, range]);
  const [solo, setSolo] = useState(() => !trackInMix(base, range));
  const [chosen, choose] = useState("original");
  const [error, report] = useState("");
  const [feedback, edit] = useState("");
  const [remote, setRemote] = useState<PhraseTake>();
  const [pending, setPending] = useState<"model" | "mcp">();
  const request = useRef<AbortController | null>(null);
  const audio = useStudioAudio(report, false);
  const local = useMemo(() => {
    const takes = new Map<string, PhraseTake>();
    takes.set("original", { name: t("phraseRev.original"), project: base, count: source.notes.length });
    for (const kind of ["sparse", "soft", "accent"] as const) {
      // Avoid offering a silent velocity layer or a no-op on a single attack.
      try { takes.set(kind, localPhraseTake(revision, kind, t("phraseRev." + kind))); }
      catch { /* The original and AI revision remain available. */ }
    }
    return takes;
  }, [base, revision, source, language]);
  const takes = new Map(local);
  if (remote) takes.set("remote", remote);
  const selected = takes.get(chosen);
  const pageId = bridge.status.pageId;
  const connected = bridge.status.state === "connected";
  useLayoutEffect(() => {
    setPending(undefined);
    return () => { request.current?.abort(); request.current = null; };
  }, [pageId, revision]);

  function cancel() {
    request.current?.abort();
    request.current = null;
    setPending(undefined);
    report("");
  }

  async function ask(mode: "model" | "mcp") {
    if (request.current || !connected || !feedback.trim()) return;
    audio.stop();
    report("");
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setPending(mode);
    const brief = phraseBrief(source, feedback.trim(), language);
    async function accept(raw: unknown, active: () => boolean) {
      if (signal.aborted || !active()) throw Error("ai.stale");
      const take = acceptPhraseTake(revision, raw);
      await audio.renderer.render(take.project, signal);
      if (signal.aborted || !active()) throw Error("ai.stale");
      audio.stop();
      setRemote(take);
      choose("remote");
      report("");
      setPending(undefined);
      request.current = null;
    }
    const issue = (error: unknown) => error instanceof Error && [
      "phraseRev.unchanged", "phraseRev.rotation", "phraseRev.hit", "phraseBlock.limit",
      "error.render", "error.renderBudget", "error.scRuntime", "error.soundFontRuntime", "error.scVersion", "error.scSignal",
    ].includes(error.message)
      ? error.message : "phraseRev.invalid";
    if (mode === "mcp") {
      const release = bridge.exchange.offer(brief, async (raw, active) => {
        try { await accept(raw, active); }
        catch (e) {
          if (!signal.aborted && active()) report(issue(e));
          throw e;
        }
      });
      signal.addEventListener("abort", release, { once: true });
      return;
    }
    try {
      const raw = await bridge.model({ action: "compose", brief }, signal);
      if (!signal.aborted) await accept(raw, () => true);
    } catch (e) {
      if (signal.aborted) return;
      report(e instanceof Error && /^(aiModel\.|ai\.connectionError)/.test(e.message) ? modelMessage(e) : issue(e));
      request.current = null;
      setPending(undefined);
    }
  }

  function preview(key: string, take: PhraseTake) {
    report("");
    choose(key);
    void audio.audition(key, async () => {
      const project = solo ? listenToTrack(take.project, range) : take.project;
      return auditionExcerpt(await audio.renderer.render(project), playback);
    });
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="resource-dialog phrase-revision">
      <DialogTitle>{t("phraseRev.open")}</DialogTitle>
      <strong>{t("phraseRev.scope", source.layer.name, revision.bars, source.notes.length)}</strong>
      {!source.notes.length ? <p>{t("phraseRev.empty")}</p> : <>
        <p className="field-help">{t("phraseRev.info")}</p>
        {range.allPasses && <strong>{t("phraseRev.allPasses")}</strong>}
        <div className="button-group">
          {([false, true] as const).map(value => <Button key={String(value)} size="sm"
            variant={solo === value ? "secondary" : "ghost"} aria-pressed={solo === value}
            onClick={() => { audio.stop(); setSolo(value); }}>{t(value ? "phraseRev.solo" : "phraseRev.mix")}</Button>)}
        </div>
        <div className="revision-takes" role="group" aria-label={t("phraseRev.compare")}>
          {Array.from(takes, ([key, take]) => <Button key={key} variant="outline"
            aria-pressed={chosen === key} onClick={() => preview(key, take)}>
            {audio.playing === key ? <Square size={14}/> : <Play size={14}/>}
            <span>{t("phraseRev.line", take.name, take.count)}</span>
            {chosen === key && <Check size={15}/>}
          </Button>)}
        </div>
        {!!selected?.shortSamples && <p role="status" className="field-help">
          {t("phraseRev.shortSamples", selected.shortSamples)}
        </p>}
        {!!selected?.clippedTails && <p role="status" className="field-help">
          {t("phraseRev.clippedTails", selected.clippedTails)}
        </p>}
        {connected ? <>
          <label className="resource-field">{t("phraseRev.ai")}
            <textarea rows={2} disabled={!!pending} placeholder={t("phraseRev.hint")} value={feedback}
              maxLength={800} onChange={e => edit(e.currentTarget.value)}/>
          </label>
          <p className="field-help">{t("phraseRev.privacy")}</p>
          {pending ? <div role="status">
            <p>{t(pending === "mcp" ? "phraseRev.wait" : "aiMusic.generating")}</p>
            {pending === "mcp" && <div className="resource-field">
              <textarea rows={3} readOnly aria-label={t("ai.copy")} value={t("phraseRev.prompt", pageId)} onFocus={e => e.target.select()}/>
            </div>}
            <Button size="sm" variant="outline" onClick={cancel}>{t("aiMusic.cancel")}</Button>
          </div> : <div className="button-group">
            {bridge.settings && <Button variant="outline" disabled={!feedback.trim()} onClick={() => void ask("model")}>
              {t("phraseRev.model", bridge.settings.model)}</Button>}
            <Button variant="outline" disabled={!feedback.trim()} onClick={() => void ask("mcp")}>{t("aiMusic.mcpRevise")}</Button>
          </div>}
        </> : <p className="field-help">{t("phraseRev.connect")}</p>}
      </>}
      {error && <p role="alert">{t(error)}</p>}
      <div className="button-group revision-actions">
        <Button variant="ghost" onClick={onClose}>{t("action.cancel")}</Button>
        <Button disabled={!!pending || !selected || chosen === "original"}
          onClick={() => { if (selected && chosen !== "original") onApply(selected.project); }}>{t("phraseRev.apply")}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
