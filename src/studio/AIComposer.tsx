import { useContext, useEffect, useRef, useState } from "react";
import { ArrowRight, Play, Square } from "lucide-react";
import { Button } from "@momo/workbench/react";
import { ModelSettings, modelMessage } from "../ModelSettings";
import { t, useLanguage } from "../i18n";
import { uid, type Project } from "../model";
import { MusicContext, type MusicBridge } from "./musicExchange";
import { compileScores, scoreFormat, scorePalette } from "./aiScore";
import { analyzeReference, type ReferenceAnalysis } from "./referenceAnalysis";
import type { useStudioAudio } from "./useStudioAudio";
import type { MusicDirection } from "./workspace";

type Round = {
  takes: Awaited<ReturnType<typeof compileScores>>;
  selected: number;
};
type Props = {
  plan: ReturnType<typeof useCompositionPlan>;
  visible: boolean;
  direction: MusicDirection;
  creating: boolean;
  audio: ReturnType<typeof useStudioAudio>;
  onPreview: (id: string, project: Project) => void;
  onCreate: (project: Project) => void;
};
const letter = (i: number) => "ABC"[i];

// Keep the author's intentions while looking for another reference, only for this dialog.
export function useCompositionPlan(initial?: MusicDirection) {
  const bridge = useContext(MusicContext);
  const [mode, setMode] = useState<"local" | "ai">(() =>
    bridge?.settings || initial?.source === "ai" ? "ai" : "local",
  );
  const [options, setOptions] = useState({
    seconds: "30",
    loop: true,
    instrumentPreference: "",
    instructions: "",
  });
  return { mode, setMode, options, setOptions };
}

function Connection({ bridge }: { bridge: MusicBridge }) {
  const [origin, setOrigin] = useState("http://127.0.0.1:8799");
  const [error, setError] = useState("");
  const busy = bridge.status.state === "connecting";
  let port = "8799";
  try {
    port = new URL(origin).port || "80";
  } catch {
    /* checked when connecting */
  }
  return (
    <div className="sf-ai-connection">
      <div className="sf-compose-line">
        <p>{t("aiMusic.connection")}</p>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => {
            setError("");
            void bridge.connect(origin).catch(() => setError("ai.localOnly"));
          }}
        >
          {t(busy ? "ai.connecting" : "aiMusic.connect")}
        </Button>
      </div>
      <details>
        <summary>{t("aiMusic.help")}</summary>
        <p>{t("aiMusic.setup")}</p>
        <a href={import.meta.env.BASE_URL + "ai/momo-sound-forge.zip"} download>
          {t("ai.download")}
        </a>
        <code>
          node scripts/server.mjs --port {port} --allow-origin{" "}
          {globalThis.location?.origin}
        </code>
        <label>
          {t("ai.advanced")}
          <input
            type="text"
            value={origin}
            disabled={busy}
            onChange={(e) => setOrigin(e.target.value)}
          />
        </label>
      </details>
      {(error || bridge.status.error) && (
        <p role="alert">{t(error || bridge.status.error!)}</p>
      )}
    </div>
  );
}

function useAnalysis(id: number | undefined) {
  const [value, setValue] = useState<ReferenceAnalysis | null>();
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let disposed = false;
    analyzeReference(id, controller.signal)
      .then((result) => {
        if (!disposed) setValue(result);
      })
      .catch(() => {
        if (!disposed) setValue(null);
      })
      .finally(() => clearTimeout(timer));
    return () => {
      disposed = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [id]);
  return value;
}

export function AIComposer({
  plan,
  visible,
  direction,
  creating,
  audio,
  onPreview,
  onCreate,
}: Props) {
  const bridge = useContext(MusicContext);
  const language = useLanguage();
  const { options, setOptions } = plan;
  const { seconds, loop, instrumentPreference, instructions } = options;
  const [feedback, setFeedback] = useState("");
  const [revise, setRevise] = useState(true);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState("");
  const [job, setJob] = useState<"model" | "mcp">();
  const running = useRef<AbortController | null>(null);
  const connected = bridge?.status.state === "connected";
  const pageId = bridge?.status.pageId;
  const analysis = useAnalysis(visible ? direction.referenceId : undefined);
  const analyzing = !!direction.referenceId && analysis === undefined;
  const valid =
    Number.isInteger(Number(seconds)) &&
    Number(seconds) >= 8 &&
    Number(seconds) <= 60;
  const disabled = !!job || creating;
  const round = rounds[index];
  const chosen = round?.takes[round.selected];
  const [copied, setCopied] = useState("");
  const resultArea = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setJob(undefined);
    return () => {
      running.current?.abort();
      running.current = null;
    };
  }, [visible, pageId]);

  function cancel() {
    running.current?.abort();
    running.current = null;
    setJob(undefined);
    setCopied("");
    setError("");
  }

  async function request(mode: "model" | "mcp") {
    if (!bridge || !connected || !valid || running.current || analyzing) return;
    audio.stop();
    setError("");
    setCopied("");
    const controller = new AbortController();
    const { signal } = controller;
    running.current = controller;
    setJob(mode);
    const finish = () => {
      if (running.current === controller) {
        running.current = null;
        setJob(undefined);
      }
    };
    try {
      const palette = await scorePalette();
      if (signal.aborted) return;
      const goal = { seconds: Number(seconds), loop };
      const brief = {
        requestId: uid(),
        language,
        scene: direction.scene,
        mood: direction.moodId,
        ...(direction.referenceId
          ? {
              reference: {
                feelings: [
                  direction.feeling,
                  direction.secondaryFeeling,
                ].filter(Boolean),
                listenerRatings: direction.profile,
                analysis: analysis ?? undefined,
              },
            }
          : {}),
        ...goal,
        instrumentPreference: instrumentPreference.trim(),
        instructions: instructions.trim(),
        scoreFormat,
        instruments: palette.instruments,
        ...(round && revise
          ? {
              revision: {
                selected: letter(round.selected),
                previousCandidates: round.takes.map((take) => take.score),
                feedback: feedback.trim(),
              },
            }
          : {}),
      };
      const accept = async (raw: unknown, active: () => boolean) => {
        const takes = await compileScores(raw, palette, goal);
        if (signal.aborted || !active()) throw Error("ai.stale");
        audio.stop();
        setRounds(
          round ? [round, { takes, selected: 0 }] : [{ takes, selected: 0 }],
        );
        setIndex(round ? 1 : 0);
        setRevise(true);
        setFeedback("");
        setError("");
        finish();
        requestAnimationFrame(() =>
          resultArea.current?.scrollIntoView({ block: "nearest" }),
        );
      };
      if (mode === "mcp") {
        const release = bridge.exchange.offer(brief, async (raw, active) => {
          try {
            await accept(raw, active);
          } catch (e) {
            if (active() && !signal.aborted) setError(modelMessage(e));
            throw e;
          }
        });
        signal.addEventListener("abort", release, { once: true });
        return;
      }
      const response = await bridge.model({ action: "compose", brief }, signal);
      if (!signal.aborted) await accept(response, () => !signal.aborted);
    } catch (err) {
      if (!signal.aborted) setError(modelMessage(err));
      finish();
    }
  }

  if (!bridge) return null;
  const playing = (i: number) => audio.playing === "take-" + i;
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("ai.copied");
    } catch {
      setCopied("ai.copyFailed");
    }
  };
  return (
    <div className="sf-ai-compose" hidden={!visible}>
      {direction.referenceId && (
        <p role="status">
          {analyzing
            ? t("aiMusic.analyzing")
            : !analysis
              ? t("aiMusic.ratings")
              : [
                  t("aiMusic.analyzed"),
                  analysis.tempoBpm != null
                    ? t("aiMusic.tempo", Math.round(analysis.tempoBpm))
                    : null,
                  analysis.onsetsPerSecond != null
                    ? t(
                        analysis.onsetsPerSecond < 2
                          ? "aiMusic.sparse"
                          : analysis.onsetsPerSecond < 4
                            ? "aiMusic.medium"
                            : "aiMusic.dense",
                      )
                    : null,
                  analysis.dynamicRangeDb != null
                    ? t(
                        analysis.dynamicRangeDb > 10
                          ? "aiMusic.dynamic"
                          : "aiMusic.steady",
                      )
                    : null,
                  analysis.tonalCenter && analysis.mode
                    ? t("aiMusic." + analysis.mode, analysis.tonalCenter)
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
        </p>
      )}
      <div className="sf-ai-target">
        <label>
          {t("aiMusic.seconds")}
          <input
            type="number"
            min="8"
            max="60"
            value={seconds}
            disabled={disabled}
            onChange={(e) =>
              setOptions({ ...options, seconds: e.target.value })
            }
            aria-invalid={!valid}
          />
        </label>
        <label>
          {t("aiMusic.form")}
          <select
            value={loop ? "loop" : "ending"}
            disabled={disabled}
            onChange={(e) =>
              setOptions({ ...options, loop: e.target.value === "loop" })
            }
          >
            <option value="loop">{t("aiMusic.loop")}</option>
            <option value="ending">{t("aiMusic.end")}</option>
          </select>
        </label>
        <label>
          {t("aiMusic.instrument")}
          <input
            value={instrumentPreference}
            maxLength={160}
            disabled={disabled}
            placeholder={t("aiMusic.instrumentExample")}
            onChange={(e) =>
              setOptions({ ...options, instrumentPreference: e.target.value })
            }
          />
        </label>
      </div>
      {!valid && <p role="alert">{t("aiMusic.duration")}</p>}
      <label>
        {t("aiMusic.notes")}
        <input
          value={instructions}
          maxLength={500}
          disabled={disabled}
          placeholder={t("aiMusic.notesExample")}
          onChange={(e) =>
            setOptions({ ...options, instructions: e.target.value })
          }
        />
      </label>
      {round && (
        <div className="sf-ai-results" ref={resultArea}>
          <div className="sf-compose-line">
            <h2>{t("aiMusic.audition")}</h2>
            {rounds.length > 1 && (
              <Button
                variant="ghost"
                disabled={disabled}
                onClick={() => {
                  audio.stop();
                  setIndex(1 - index);
                  setRevise(true);
                  setFeedback("");
                  setError("");
                }}
              >
                {t(index ? "aiMusic.previous" : "aiMusic.latest")}
              </Button>
            )}
          </div>
          <div className="sf-ai-takes">
            {round.takes.map(({ project }, i) => (
              <button
                key={i}
                type="button"
                className="sf-compose-take"
                aria-pressed={i === round.selected}
                disabled={disabled}
                aria-label={t(
                  playing(i) ? "aiMusic.stop" : "aiMusic.play",
                  letter(i),
                  project.name,
                )}
                onClick={() => {
                  setRounds((prev) =>
                    prev.map((entry, j) =>
                      index === j ? { ...entry, selected: i } : entry,
                    ),
                  );
                  onPreview("take-" + i, project);
                }}
              >
                <span className="sf-compose-play">
                  {playing(i) ? <Square /> : <Play />}
                  <strong>
                    {letter(i)} · {project.name}
                  </strong>
                </span>
                <small>
                  {playing(i) && !audio.audible
                    ? t("moodFlow.preparing", letter(i))
                    : t(
                        "aiMusic.info",
                        Number(project.duration.toFixed(1)),
                        Number(project.bpm?.toFixed(1)),
                        project.inputs.length,
                      )}
                </small>
                <small>
                  {project.inputs
                    .map(
                      (track) =>
                        track.player.score?.instruments[0]?.name || track.name,
                    )
                    .join(" · ")}
                </small>
                {playing(i) && audio.audible && (
                  <progress max={project.duration} value={audio.position} />
                )}
              </button>
            ))}
          </div>
          <div className="sf-compose-line sf-compose-create">
            <small>{t("aiMusic.temp")}</small>
            <Button
              className="sf-primary"
              disabled={disabled}
              onClick={() => onCreate(chosen.project)}
            >
              {t("moodFlow.create", letter(round.selected))}
              <ArrowRight />
            </Button>
          </div>
          <div
            className="sf-compose-options"
            role="group"
            aria-label={t("aiMusic.next")}
          >
            <button
              type="button"
              aria-pressed={revise}
              disabled={disabled}
              onClick={() => setRevise(true)}
            >
              {t("aiMusic.feedback", letter(round.selected))}
            </button>
            <button
              type="button"
              aria-pressed={!revise}
              disabled={disabled}
              onClick={() => setRevise(false)}
            >
              {t("aiMusic.fresh")}
            </button>
          </div>
          {revise ? (
            <label>
              <input
                aria-label={t("aiMusic.feedback", letter(round.selected))}
                value={feedback}
                maxLength={500}
                disabled={disabled}
                placeholder={t("aiMusic.feedbackExample")}
                onChange={(e) => setFeedback(e.target.value)}
              />
            </label>
          ) : (
            <p>{t("aiMusic.freshHint")}</p>
          )}
        </div>
      )}
      {!connected ? (
        <Connection bridge={bridge} />
      ) : (
        <>
          <div className="sf-compose-line">
            <ModelSettings disabled={disabled} />
            <Button
              variant="ghost"
              disabled={disabled}
              onClick={() => void bridge.disconnect()}
            >
              {t("ai.disconnect")}
            </Button>
          </div>
          <p>{t("aiMusic.privacy")}</p>
          {job ? (
            <div className="sf-compose-line">
              <strong role="status">
                {t(job === "mcp" ? "aiMusic.wait" : "aiMusic.generating")}
              </strong>
              <Button variant="outline" onClick={cancel}>
                {t("aiMusic.cancel")}
              </Button>
            </div>
          ) : (
            <div className="sound-ai-actions">
              {bridge.settings && (
                <Button
                  className="sf-primary"
                  disabled={!valid || disabled || analyzing}
                  onClick={() => void request("model")}
                >
                  {t(round && revise ? "aiMusic.rewrite" : "aiMusic.generate")}
                </Button>
              )}
              <Button
                variant="outline"
                disabled={!valid || disabled || analyzing}
                onClick={() => void request("mcp")}
              >
                {t(round && revise ? "aiMusic.mcpRevise" : "aiMusic.mcp")}
              </Button>
            </div>
          )}
          {job === "mcp" && (
            <div className="sf-ai-handoff">
              <p>{t("aiMusic.prompt", pageId)}</p>
              <div className="sound-ai-actions">
                <Button
                  variant="outline"
                  onClick={() => void copy(t("aiMusic.prompt", pageId))}
                >
                  {t("ai.copy")}
                </Button>
                {bridge.status.configuration && (
                  <Button
                    variant="outline"
                    onClick={() =>
                      void copy(
                        JSON.stringify(bridge.status.configuration, null, 2),
                      )
                    }
                  >
                    {t("ai.copyConfig")}
                  </Button>
                )}
                {copied && <small role="status">{t(copied)}</small>}
              </div>
            </div>
          )}
        </>
      )}
      {error && <p role="alert">{t(error)}</p>}
    </div>
  );
}
