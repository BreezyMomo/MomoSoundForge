import {
  memo,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  ArrowRight,
  Check,
  Map,
  Pause,
  Play,
  Search,
  Shuffle,
  Sparkles,
  Square,
} from "lucide-react";
import { Button } from "@momo/workbench/react";
import { t, useLanguage } from "../i18n";
import type { Project } from "../model";
import { trackHues } from "../trackLayout";
import { clipNumber } from "./EmotionAtlas";
import { moodFor, moodOptions, moodProject } from "./moodScore";
import {
  clipAudio,
  feelingName,
  feelings,
  topFeelings,
  MAP_ORIGIN,
  type ReferenceClip,
} from "./referenceClips";
import { StudioMonitor, useStudioAudio } from "./useStudioAudio";
import type { MusicDirection } from "./workspace";
import { MusicContext } from "./musicExchange";
import { AIComposer, type useCompositionPlan } from "./AIComposer";

// A compact pair of labels fits on the audition card. The map keeps the full ratings.
const shortLabels = new Set([
  "tense",
  "calm",
  "defiant",
  "victory",
  "mystery",
  "pride",
  "longing",
  "mystical",
]);
function clipLabel(label: string) {
  const key = feelings.find(([original]) => original === label)?.[1];
  return key && shortLabels.has(key)
    ? t("moodFlow.tag." + key)
    : feelingName(label);
}

type Props = {
  plan: ReturnType<typeof useCompositionPlan>;
  scene: string;
  goal?: string;
  direction?: MusicDirection;
  suggestions: ReferenceClip[];
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  onMore: () => void;
  onTarget: (id?: string) => void;
  onReference: (track: ReferenceClip) => void;
  onScene: (value: string) => void;
  onChoose: (direction: MusicDirection) => void;
  onExplore: (auditioned?: number) => void;
  onCreate: (project: Project, direction: MusicDirection) => Promise<void>;
};

// The sketch is the same four bars delivered to the editor, including rests.
const ScorePreview = memo(function ScorePreview({
  project,
}: {
  project: Project;
}) {
  const hues = trackHues(project.inputs);
  return (
    <span className="sf-sketch-score" aria-hidden="true">
      {project.inputs.map(({ id, player }) => {
        const notes = player.score?.notes ?? [];
        const low = Math.min(...notes.map((n) => n.midi));
        const high = Math.max(...notes.map((n) => n.midi));
        return (
          <svg
            key={id}
            viewBox="0 0 320 24"
            preserveAspectRatio="none"
            style={{ "--track-hue": hues.get(id) } as CSSProperties}
          >
            {notes.map((note) => (
              <rect
                key={note.id}
                x={note.start * 20}
                y={
                  high === low
                    ? 10
                    : 2 + ((high - note.midi) * 16) / (high - low)
                }
                width={Math.max(1, note.duration * 20)}
                height="3.5"
                rx="1"
                fill="currentColor"
              />
            ))}
          </svg>
        );
      })}
    </span>
  );
});

const variants = [0, 1] as const;
const variantName = (v: 0 | 1) => (v === 0 ? "A" : "B");

export function MoodComposer({
  plan,
  scene,
  goal,
  direction,
  suggestions,
  failed,
  loading,
  onRetry,
  onMore,
  onTarget,
  onReference,
  onScene,
  onChoose,
  onExplore,
  onCreate,
}: Props) {
  const language = useLanguage();
  const sceneId = useId();
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const bridge = useContext(MusicContext);
  const { mode, setMode } = plan;
  const useAI = !!bridge && mode === "ai";
  const [openedAI, setOpenedAI] = useState(false);
  const audio = useStudioAudio(setError);
  const pendingTake = useRef<AbortController | null>(null);
  const match = useMemo(() => {
    const suggestion = moodFor(scene);
    return moodOptions.find(({ id }) => id === suggestion);
  }, [scene]);
  const option = moodOptions.find(({ id }) => id === goal);
  const variation = direction?.variation ?? 0;
  const profile = direction?.profile;
  const composing = !!direction && !!option;
  const projects = useMemo(
    () =>
      composing ? variants.map((v) => moodProject(option.id, v, profile)) : [],
    [composing, option, profile, language],
  );

  // Stream a reference only on request. The recording never reaches the score renderer.
  const monitor = useContext(StudioMonitor);
  const player = useRef<HTMLAudioElement>(null);
  const [current, setCurrent] = useState<number>();
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState(false);
  const selected = suggestions.find((track) => track.id === current);
  useEffect(() => {
    const el = player.current!;
    return () => {
      el.pause();
      el.removeAttribute("src");
      el.load();
    };
  }, []);

  function stopClip() {
    player.current?.pause();
    setCurrent(undefined);
    setListening(false);
    setHeard(false);
  }
  function stop() {
    pendingTake.current?.abort();
    audio.stop();
    stopClip();
    setError("");
  }
  function listen(id: number) {
    const el = player.current!;
    pendingTake.current?.abort();
    audio.stop();
    setError("");
    if (current === id && !el.paused) {
      el.pause();
      return;
    }
    if (current !== id || el.error) {
      setCurrent(id);
      setHeard(false);
      el.src = clipAudio(id);
    }
    el.volume = monitor;
    const url = el.src;
    void el.play().catch((err) => {
      if (err.name !== "AbortError" && el.src === url) {
        setListening(false);
        setError("mood.audioError");
      }
    });
  }
  function preview(v: 0 | 1) {
    if (!direction) return;
    stopClip();
    setError("");
    onChoose({ ...direction, source: undefined, variation: v });
    void audio.audition(variantName(v), projects[v], true);
  }
  async function create(candidate?: Project) {
    if (!direction || creating) return;
    stop();
    setCreating(true);
    try {
      await onCreate(candidate ?? projects[variation], {
        ...direction,
        source: candidate ? "ai" : undefined,
      });
    } catch {
      // The workspace reports errors for draft saves and project switches.
    } finally {
      setCreating(false);
    }
  }

  return (
    <section className="sf-composer">
      <audio
        ref={player}
        className="sf-compose-audio"
        preload="none"
        onPlaying={() => {
          setHeard(true);
          setListening(true);
        }}
        onPause={() => {
          if (player.current?.paused) setListening(false);
        }}
        onEnded={() => setListening(false)}
      />
      <header className="sf-compose-line">
        <h1>
          <label htmlFor={sceneId}>{t("moodFlow.question")}</label>
        </h1>
        {(scene || goal) && (
          <button
            type="button"
            className="sf-reset-mood"
            disabled={creating}
            onClick={() => {
              stop();
              onScene("");
            }}
          >
            {t("moodFlow.reset")}
          </button>
        )}
      </header>
      <div className="sf-compose-scene sf-mood-input">
        <Search />
        <input
          id={sceneId}
          value={scene}
          placeholder={t("moodFlow.example")}
          disabled={creating}
          maxLength={500}
          onChange={(e) => {
            stop();
            onScene(e.target.value);
          }}
        />
      </div>
      <div
        className="sf-compose-options"
        role="group"
        aria-label={t("moodFlow.options")}
      >
        {moodOptions.map(({ id, nameKey }) => (
          <button
            type="button"
            key={id}
            aria-pressed={goal === id}
            disabled={creating}
            onClick={() => {
              if (id === goal) return;
              stop();
              onTarget(id);
            }}
          >
            {goal === id && <Check />}
            {t(nameKey)}
          </button>
        ))}
      </div>
      <div className="sf-compose-match" role="status">
        {!option ? (
          t(scene.trim() ? "moodFlow.noMatch" : "moodFlow.start")
        ) : match && match.id === goal ? (
          t("moodFlow.recommend", t(match.nameKey))
        ) : match ? (
          <button
            type="button"
            disabled={creating}
            onClick={() => {
              stop();
              onTarget();
            }}
          >
            {t("moodFlow.clear")}
          </button>
        ) : null}
      </div>
      {option && !direction && (
        <section className="sf-compose-choice sf-reference-choices">
          <div className="sf-compose-line">
            <h2>{t("moodFlow.find", t(option.nameKey))}</h2>
            <div className="sf-reference-actions">
              {suggestions.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    stop();
                    onMore();
                  }}
                >
                  <Shuffle />
                  {t("mood.more")}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  stop();
                  onExplore(heard ? selected?.id : undefined);
                }}
              >
                <Map />
                {t("mood.title")}
              </button>
            </div>
          </div>
          {loading ? (
            <p role="status">{t("moodFlow.loading")}</p>
          ) : failed ? (
            <div className="sf-reference-actions">
              <p role="status">{t("moodFlow.unavailable")}</p>
              <button type="button" onClick={onRetry}>
                {t("mood.retry")}
              </button>
            </div>
          ) : suggestions.length ? (
            <div className="sf-reference-picks">
              {suggestions.map((track) => {
                const active = current === track.id;
                const playing = active && listening;
                const labels = topFeelings(track)
                  .slice(0, 2)
                  .map(([label]) => clipLabel(label));
                return (
                  <button
                    type="button"
                    key={track.id}
                    className="sf-reference-pick"
                    aria-pressed={active}
                    aria-label={
                      t(
                        playing
                          ? "moodFlow.pauseReference"
                          : "moodFlow.playReference",
                        clipNumber(track.id),
                      ) +
                      " · " +
                      labels.join(" · ")
                    }
                    onClick={() => listen(track.id)}
                  >
                    {playing ? <Pause /> : <Play />}
                    <span>
                      <strong>{labels.join(" · ")}</strong>
                      <small>
                        {clipNumber(track.id)}
                        {playing ? " · " + t("moodFlow.playing") : ""}
                      </small>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p role="status">{t("mood.noMatch")}</p>
          )}
          {!!suggestions.length && (
            <div className="sf-compose-line sf-reference-feedback">
              <small>
                {selected && heard
                  ? t("moodFlow.selected", clipNumber(selected.id))
                  : t("moodFlow.listenHint")}
              </small>
              <a
                href={selected?.source || MAP_ORIGIN}
                target="_blank"
                rel="noreferrer"
              >
                {t(selected?.source ? "mood.trackOrigin" : "mood.credits")}
              </a>
            </div>
          )}
          <div className="sf-compose-line sf-compose-create">
            <Button
              variant="outline"
              onClick={() => {
                stop();
                onChoose({ scene, moodId: option.id, variation: 0 });
              }}
            >
              {t("moodFlow.skip")}
            </Button>
            {!!suggestions.length && (
              <Button
                className="sf-primary"
                disabled={!selected || !heard}
                onClick={() => {
                  if (selected) {
                    stop();
                    onReference(selected);
                  }
                }}
              >
                {t("moodFlow.use")}
                <ArrowRight />
              </Button>
            )}
          </div>
        </section>
      )}
      {option && direction && (
        <section className="sf-compose-choice" aria-label={t("aiMusic.method")}>
          <div className="sf-compose-line sf-reference-summary">
            {direction.referenceId && direction.feeling ? (
              <button
                type="button"
                className="sf-compare-reference"
                disabled={creating}
                onClick={() => listen(direction.referenceId!)}
              >
                {listening ? <Pause /> : <Play />}
                {t(
                  "moodFlow.reference",
                  clipNumber(direction.referenceId),
                  direction.secondaryFeeling
                    ? [direction.feeling, direction.secondaryFeeling]
                        .map(clipLabel)
                        .join(" · ")
                    : clipLabel(direction.feeling),
                )}
              </button>
            ) : (
              <small>{t("moodFlow.noReference")}</small>
            )}
            {profile && !useAI && (
              <small>
                {t(
                  "moodFlow.adjusted",
                  option.bpm,
                  projects[0].bpm,
                  t(
                    profile.valence > 5
                      ? "moodFlow.brighter"
                      : profile.valence < 5
                        ? "moodFlow.darker"
                        : "moodFlow.neutral",
                  ),
                )}
              </small>
            )}
            <button
              type="button"
              disabled={creating}
              onClick={() => {
                stop();
                onTarget(option.id);
              }}
            >
              {t(direction.referenceId ? "moodFlow.change" : "moodFlow.choose")}
            </button>
          </div>
          {bridge && (
            <div
              className="sf-compose-options sf-ai-method"
              role="group"
              aria-label={t("aiMusic.method")}
            >
              <button
                type="button"
                disabled={creating}
                aria-pressed={!useAI}
                onClick={() => {
                  if (useAI) {
                    stop();
                    setOpenedAI(true);
                    setMode("local");
                  }
                }}
              >
                {t("aiMusic.local")}
              </button>
              <button
                type="button"
                disabled={creating}
                aria-pressed={useAI}
                onClick={() => {
                  if (!useAI) {
                    stop();
                    setOpenedAI(true);
                    setMode("ai");
                  }
                }}
              >
                <Sparkles />
                {t("aiMusic.tab")}
              </button>
            </div>
          )}
          {(useAI || openedAI) && bridge && (
            <AIComposer
              plan={plan}
              key={[
                direction.moodId,
                direction.referenceId,
                direction.scene,
              ].join("|")}
              visible={useAI}
              direction={direction}
              creating={creating}
              audio={audio}
              onPrepareTake={(controller) => {
                pendingTake.current = controller;
                stopClip();
                setError("");
              }}
              onCreate={(candidate) => void create(candidate)}
            />
          )}
          {!useAI && (
            <>
              <div className="sf-compose-line">
                <h2>
                  {t(option.nameKey)} · {t("moodFlow.originals")}
                </h2>
                <small>
                  {t(
                    "moodFlow.cycle",
                    Number(projects[0].duration.toFixed(2)),
                    projects[0].bpm,
                  )}
                </small>
              </div>
              <p>{t(option.hintKey)}</p>
              <div className="sf-compose-pair">
                {variants.map((v) => {
                  const letter = variantName(v);
                  const playing = audio.playing === letter;
                  const action = t(
                    playing ? "moodFlow.stop" : "moodFlow.play",
                    letter,
                  );
                  const description = t(
                    v === 0 ? "moodFlow.breath" : "moodFlow.drive",
                  );
                  return (
                    <button
                      type="button"
                      key={v}
                      className="sf-compose-take"
                      aria-pressed={v === variation}
                      aria-label={action + " · " + description}
                      disabled={creating}
                      onClick={() => preview(v)}
                    >
                      <span className="sf-compose-play">
                        {playing ? <Square /> : <Play />}
                        <strong>
                          {playing && !audio.audible
                            ? t("moodFlow.preparing", letter)
                            : action}
                        </strong>
                        <small>{description}</small>
                      </span>
                      <span className="sf-compose-preview">
                        <ScorePreview project={projects[v]} />
                        {playing && audio.audible && (
                          <i
                            style={{
                              left:
                                (100 * audio.position) / projects[v].duration +
                                "%",
                            }}
                          />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="sf-compose-line sf-compose-create">
                <small>{t("moodFlow.new")}</small>
                <Button
                  className="sf-primary"
                  disabled={creating}
                  onClick={() => void create()}
                >
                  {t("moodFlow.create", variantName(variation))}
                  <ArrowRight />
                </Button>
              </div>
            </>
          )}
        </section>
      )}
      {error && (
        <p className="sf-clip-error" role="alert">
          {t(error)}
        </p>
      )}
    </section>
  );
}
