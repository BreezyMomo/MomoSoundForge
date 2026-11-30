import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  AudioLines,
  Bookmark,
  Check,
  ChevronDown,
  Copy,
  Headphones,
  Play,
  Pause,
  Search,
  Shuffle,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { EmotionAtlas, clipNumber, colorStyle } from "./EmotionAtlas";
import { Button } from "@momo/workbench/react";
import { t } from "../i18n";
import {
  affectAxes,
  clipAudio,
  feelingName,
  feelings,
  loadMap,
  mapBase,
  MAP_ORIGIN,
  MAP_PAPER,
  recommend,
  sceneFeelings,
  similarClips,
  topFeelings,
  type ReferenceClip,
  type View,
} from "./referenceClips";
import "./emotion-map.css";

const memoryKey = "momo.emotion-map.cowen-2020.v1";
function readBrief(): { scene: string; note: string; ids: number[] } {
  try {
    const raw = localStorage.getItem(memoryKey);
    if (raw && raw.length < 8000) {
      const data = JSON.parse(raw);
      if (typeof data.scene === "string" && Array.isArray(data.ids))
        return {
          scene: data.scene.slice(0, 500),
          note: typeof data.note === "string" ? data.note.slice(0, 500) : "",
          ids: [
            ...new Set<number>(data.ids.filter(Number.isSafeInteger)),
          ].slice(0, 60),
        };
    }
  } catch {
    /* The listening session can also run without local storage. */
  }
  return { scene: "", note: "", ids: [] };
}
function Sources() {
  return (
    <footer className="sf-map-credit">
      <details>
        <summary>{t("mood.credits")}</summary>
        <div>
          <a href={MAP_ORIGIN} target="_blank" rel="noreferrer">
            {t("mood.original")}
          </a>
          {" · "}Alan S. Cowen, Xia Fang, Disa Sauter &amp; Dacher Keltner
          {" · "}
          <a href={MAP_PAPER} target="_blank" rel="noreferrer">
            PNAS (2020)
          </a>
          <p>{t("mood.recordingCredit")}</p>
          <div className="sf-map-figs">
            {["dimensionality", "ccs", "catweightmediationcombined"].map(
              (fig) => (
                <a
                  href={mapBase + "figs/" + fig + ".png"}
                  target="_blank"
                  rel="noreferrer"
                  key={fig}
                >
                  {t("mood.figure." + fig)}
                </a>
              ),
            )}
          </div>
        </div>
      </details>
    </footer>
  );
}

export default function EmotionMap() {
  const [brief, setBrief] = useState(readBrief);
  const [tracks, setTracks] = useState<ReferenceClip[]>([]);
  const [failed, setFailed] = useState(false),
    [attempt, retry] = useState(0);
  const [label, setLabel] = useState(""),
    [page, setPage] = useState(0);
  const [view, setView] = useState<View>("all"),
    [active, setActive] = useState(0);
  const [audioError, setAudioError] = useState(false),
    [copyState, setCopyState] = useState("");
  const [playing, setPlaying] = useState(false);
  const [hoverNeedsClick, setHoverNeedsClick] = useState(false);
  const [clipQuery, setClipQuery] = useState("");
  const [numberError, setNumberError] = useState(false);
  const [similarId, setSimilarId] = useState(0);
  const audio = useRef<HTMLAudioElement>(null);
  const hoverOwnsAudio = useRef(false);
  const playRequest = useRef(0);
  const lookup = useMemo(() => new Map(tracks.map((r) => [r.id, r])), [tracks]);
  const focused = lookup.get(active);
  const saved = brief.ids.flatMap((id) => lookup.get(id) ?? []);
  const directions = useMemo(() => sceneFeelings(brief.scene), [brief.scene]);
  const picks = useMemo(() => {
    const reference = lookup.get(similarId);
    if (reference) return similarClips(tracks, reference, page);
    let targets = label ? [label] : directions.wanted;
    if (!targets.length && !brief.scene.trim())
      targets = ["Calm, relaxing, serene", "Dreamy", "Triumphant, heroic"];
    return recommend(
      tracks,
      targets.slice(0, 4),
      label ? new Set() : directions.excluded,
      page,
    );
  }, [tracks, label, directions, brief.scene, page, similarId, lookup]);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    loadMap(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setTracks(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    const el = audio.current;
    return () => {
      if (el) {
        el.pause();
        el.removeAttribute("src");
        el.load();
      }
    };
  }, [tracks]);
  useEffect(() => {
    try {
      localStorage.setItem(memoryKey, JSON.stringify(brief));
    } catch {
      /* Still available in this session. */
    }
    setCopyState("");
  }, [brief]);
  const stopHover = useCallback(() => {
    if (!hoverOwnsAudio.current) return;
    hoverOwnsAudio.current = false;
    playRequest.current++;
    audio.current?.pause();
  }, []);
  const listen = useCallback(
    (track: ReferenceClip, mode: "click" | "hover" = "click") => {
      const el = audio.current;
      if (!el) return;
      setAudioError(false);
      const url = new URL(clipAudio(track.id), document.baseURI).href;
      if (el.src === url && !el.paused) {
        if (mode === "click") {
          // Clicking a hover preview keeps it playing when the pointer leaves.
          if (!hoverOwnsAudio.current) el.pause();
          hoverOwnsAudio.current = false;
        }
        return;
      }
      const request = ++playRequest.current;
      hoverOwnsAudio.current = mode === "hover";
      // Commit src before play() so explicit clicks retain their user activation.
      flushSync(() => setActive(track.id));
      if (el.ended || (mode === "hover" && el.currentTime > 0))
        el.currentTime = 0;
      void el.play().catch((err) => {
        if (
          request !== playRequest.current ||
          el.src !== url ||
          err.name === "AbortError"
        )
          return;
        hoverOwnsAudio.current = false;
        if (mode === "hover" && err.name === "NotAllowedError")
          setHoverNeedsClick(true);
        else setAudioError(true);
      });
    },
    [],
  );
  function toggle(track: ReferenceClip) {
    setBrief((prev) => ({
      ...prev,
      ids: prev.ids.includes(track.id)
        ? prev.ids.filter((n) => n !== track.id)
        : [...prev.ids, track.id],
    }));
  }
  const briefText = [
    brief.scene,
    t("mood.briefLine"),
    ...saved.map(
      (r) =>
        "#" +
        r.id +
        " · " +
        topFeelings(r)
          .map(([k]) => feelingName(k))
          .join(" / "),
    ),
    brief.note,
    MAP_ORIGIN,
  ]
    .filter(Boolean)
    .join("\n");
  const preview = focused ?? picks[0]?.track;
  function filter(value: string) {
    setSimilarId(0);
    setPage(0);
    setLabel(value);
  }
  function playNumber(e: React.FormEvent) {
    e.preventDefault();
    const digits = clipQuery.trim().replace(/^#/, "");
    const found = /^\d{1,4}$/.test(digits)
      ? lookup.get(Number(digits))
      : undefined;
    setNumberError(!found);
    if (found) listen(found);
  }
  return (
    <section className="sf-home sf-mood">
      <header className="sf-mood-title">
        <div>
          <h1>{t("mood.title")}</h1>
          <p>{t("mood.intro")}</p>
        </div>
        {tracks.length > 0 && (
          <div className="sf-mood-stats">
            <div>
              <strong>{tracks.length.toLocaleString()}</strong>
              <span>{t("mood.clipCount")}</span>
            </div>
            <div>
              <strong>{feelings.slice(0, 13).length}</strong>
              <span>{t("mood.regionCount")}</span>
            </div>
          </div>
        )}
      </header>
      {failed ? (
        <section className="sf-mood-card sf-mood-state" role="status">
          <p>{t("mood.unavailable")}</p>
          <Button onClick={() => retry(attempt + 1)}>{t("mood.retry")}</Button>
        </section>
      ) : !tracks.length ? (
        <p role="status">{t("mood.loading")}</p>
      ) : (
        <>
          <div className="sf-mood-grid">
            <div className="sf-mood-mapcolumn">
              <EmotionAtlas
                tracks={tracks}
                view={view}
                setView={setView}
                active={active}
                label={label}
                filter={filter}
                listen={listen}
                stopHover={stopHover}
                hoverNeedsClick={hoverNeedsClick}
              />
              <form className="sf-mood-number" onSubmit={playNumber}>
                <label htmlFor="sf-clip-number">{t("mood.number")}</label>
                <div>
                  <span aria-hidden="true">#</span>
                  <input
                    id="sf-clip-number"
                    type="text"
                    inputMode="numeric"
                    placeholder="0028"
                    maxLength={6}
                    value={clipQuery}
                    aria-invalid={numberError}
                    onChange={(e) => {
                      setClipQuery(e.target.value);
                      setNumberError(false);
                    }}
                  />
                  <button
                    type="submit"
                    disabled={!clipQuery.trim()}
                    aria-label={t("mood.number")}
                  >
                    <Play size={14} />
                  </button>
                </div>
                {numberError && (
                  <span role="alert">{t("mood.numberError")}</span>
                )}
              </form>
            </div>
            <aside className="sf-mood-rail">
              <section className="sf-mood-card sf-mood-discover">
                <header className="sf-mood-cardhead">
                  <h2>
                    <SlidersHorizontal />
                    {t("mood.find")}
                  </h2>
                </header>
                <div className="sf-mood-fields">
                  <label>
                    <span>{t("mood.scene")}</span>
                    <div className="sf-mood-input">
                      <Search />
                      <input
                        maxLength={500}
                        value={brief.scene}
                        placeholder={t("mood.placeholder")}
                        onChange={(e) => {
                          setBrief({ ...brief, scene: e.target.value });
                          filter("");
                        }}
                      />
                    </div>
                  </label>
                  <label>
                    <span>{t("mood.filter")}</span>
                    <div className="sf-mood-select">
                      <select
                        value={label}
                        onChange={(e) => filter(e.target.value)}
                      >
                        <option value="">{t("mood.match")}</option>
                        {feelings.map(([k]) => (
                          <option key={k} value={k}>
                            {feelingName(k)}
                          </option>
                        ))}
                      </select>
                      <ChevronDown />
                    </div>
                  </label>
                </div>
                <div className="sf-mood-listhead">
                  <h3>
                    {similarId
                      ? t("mood.similarTitle", similarId)
                      : t("mood.candidates")}
                  </h3>
                  {!!picks.length && (
                    <button onClick={() => setPage(page + 1)}>
                      <Shuffle />
                      {t("mood.more")}
                    </button>
                  )}
                </div>
                {!!similarId && (
                  <button
                    className="sf-mood-text-action"
                    onClick={() => {
                      setSimilarId(0);
                      setPage(0);
                    }}
                  >
                    {t("mood.back")}
                  </button>
                )}
                {picks.length ? (
                  <div className="sf-mood-picks">
                    {picks.map(({ track, label: direction }) => {
                      const selected = active === track.id;
                      return (
                        <button
                          key={track.id}
                          className="sf-mood-pick"
                          style={colorStyle(track.views[view].letter)}
                          aria-pressed={selected}
                          onClick={() => listen(track)}
                        >
                          <span className="sf-mood-play-icon">
                            {selected && playing ? <Pause /> : <Play />}
                          </span>
                          <strong>{feelingName(direction)}</strong>
                          <small>{clipNumber(track.id)}</small>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="sf-mood-nomatch">{t("mood.noMatch")}</p>
                )}
              </section>
              <section
                className="sf-mood-card sf-mood-player"
                hidden={!preview}
                id="sf-mood-player"
                tabIndex={-1}
              >
                <header className="sf-mood-cardhead">
                  <h2>
                    <Headphones />
                    {t("mood.listen")}
                  </h2>
                </header>
                {preview && (
                  <div
                    className="sf-mood-now"
                    style={colorStyle(preview.views[view].letter)}
                  >
                    <span className="sf-mood-disc" aria-hidden="true">
                      <i />
                    </span>
                    <div>
                      <small>{clipNumber(preview.id)}</small>
                      <h3>{feelingName(topFeelings(preview)[0][0])}</h3>
                    </div>
                    <button
                      className="sf-mood-save"
                      aria-label={t(
                        brief.ids.includes(preview.id)
                          ? "mood.kept"
                          : "mood.keep",
                      )}
                      title={t(
                        brief.ids.includes(preview.id)
                          ? "mood.kept"
                          : "mood.keep",
                      )}
                      aria-pressed={brief.ids.includes(preview.id)}
                      disabled={
                        !brief.ids.includes(preview.id) && saved.length >= 60
                      }
                      onClick={() => toggle(preview)}
                    >
                      {brief.ids.includes(preview.id) ? (
                        <Check />
                      ) : (
                        <Bookmark />
                      )}
                    </button>
                  </div>
                )}
                <audio
                  ref={audio}
                  controls
                  preload="metadata"
                  src={preview ? clipAudio(preview.id) : undefined}
                  aria-label={t("mood.listen")}
                  onPlay={() => {
                    setPlaying(true);
                    setHoverNeedsClick(false);
                    if (preview) setActive(preview.id);
                  }}
                  onPause={() => setPlaying(false)}
                  onEnded={() => setPlaying(false)}
                  onLoadedMetadata={() => setAudioError(false)}
                  onError={() => setAudioError(true)}
                />
                {audioError && <p role="alert">{t("mood.audioError")}</p>}
                {preview && (
                  <div className="sf-mood-playerfoot">
                    <button
                      className="sf-mood-text-action"
                      onClick={() => {
                        setSimilarId(preview.id);
                        setPage(0);
                      }}
                    >
                      <AudioLines />
                      {t("mood.similar")}
                    </button>
                    <details className="sf-map-ratings">
                      <summary>{t("mood.ratings")}</summary>
                      <div className="sf-mood-ratinglist">
                        {Object.entries(preview.ratings)
                          .sort((a, b) => b[1] - a[1])
                          .map(([k, n]) => (
                            <span key={k}>
                              {feelingName(k)} <b>{n}%</b>
                            </span>
                          ))}
                      </div>
                      <p>
                        {affectAxes
                          .map(
                            (key, i) =>
                              t("mood.axis." + key) +
                              " " +
                              (preview.affect[i] ?? "—"),
                          )
                          .join(" · ")}
                      </p>
                      {preview.source ? (
                        <a
                          href={preview.source}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {t("mood.trackOrigin")}
                        </a>
                      ) : (
                        <p>{t("mood.noOrigin")}</p>
                      )}
                    </details>
                  </div>
                )}
              </section>
            </aside>
          </div>
          {!!saved.length && (
            <section className="sf-mood-card sf-mood-saved">
              <header className="sf-mood-cardhead">
                <h2>
                  <Bookmark />
                  {t("mood.referenceList")} <small>{saved.length}</small>
                </h2>
                <button
                  className="sf-mood-text-action"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(briefText);
                      setCopyState("mood.copied");
                    } catch {
                      setCopyState("mood.manual");
                    }
                  }}
                >
                  <Copy />
                  {t("mood.copy")}
                </button>
              </header>
              <div className="sf-mood-savedlist">
                {saved.map((r) => (
                  <div key={r.id}>
                    <button onClick={() => listen(r)}>
                      <Play />
                      {clipNumber(r.id)} · {feelingName(topFeelings(r)[0][0])}
                    </button>
                    <button
                      aria-label={t("mood.remove", r.id)}
                      onClick={() => toggle(r)}
                    >
                      <X />
                    </button>
                  </div>
                ))}
              </div>
              <label>
                {t("mood.notes")}
                <textarea
                  maxLength={500}
                  value={brief.note}
                  onChange={(e) => setBrief({ ...brief, note: e.target.value })}
                />
              </label>
              {copyState && <p role="status">{t(copyState)}</p>}
              {copyState === "mood.manual" && (
                <textarea
                  readOnly
                  value={briefText}
                  onFocus={(e) => e.target.select()}
                />
              )}
            </section>
          )}
        </>
      )}
      <Sources />
    </section>
  );
}
