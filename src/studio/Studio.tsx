import scWasmUrl from "supersonic-scsynth-core/wasm/clockwork-scsynth.wasm?url";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  ChevronRight,
  CirclePlus,
  Clock3,
  FolderClosed,
  FolderOpen,
  House,
  LibraryBig,
  Mic,
  Music2,
  Play,
  Repeat2,
  Settings2,
  Square,
  X,
} from "lucide-react";
import { Button } from "@momo/workbench/react";
import { AppearancePreferences } from "../AppearancePreferences";
import { LanguagePreferences } from "../LanguagePreferences";
import { AudioPlayer } from "../audio";
import { t, useLanguage } from "../i18n";
import {
  encodeSamples,
  makeProject,
  MAX_ASSET_BYTES,
  MAX_SAMPLE_FRAMES,
  uid,
  type Project,
} from "../model";
import { recordingProject } from "../recordingDefinition";
import { readProjectFile } from "../resourcePackage";
import { writeDraft } from "../storage";
import { crateProject, defaultCrate, readCrate } from "./crate";
import CrateEditor from "./CrateEditor";
import {
  editorWorks,
  rememberEditor,
  newWork,
  recentWorks,
  remember,
  type CrateWork,
} from "./sessions";
import { villageProject } from "./village";
import { useStudioAudio } from "./useStudioAudio";
import "./studio.css";

const FullEditor = lazy(() => import("../App"));
type Screen = "home" | "crate" | "works" | "editor";
type Entry = { project?: Project; panel?: "notes" | "library"; key: string };
function route() {
  const [view, id] = location.hash.slice(1).split("/");
  return { view, id: id && /^[\w-]{1,90}$/.test(id) ? id : "" };
}
function readRecent() {
  try {
    return recentWorks();
  } catch {
    return [];
  }
}
function HomeCard({
  music,
  playing,
  onPreview,
  onStart,
}: {
  music?: boolean;
  playing: boolean;
  onPreview: () => void;
  onStart: () => void;
}) {
  const title = t(music ? "studio.village" : "studio.crate");
  return (
    <article className="sf-card">
      <div className={"sf-cover " + (music ? "sf-village" : "sf-wood")}>
        <div>
          <small>{t("studio.demo")}</small>
          <strong>{title}</strong>
        </div>
        <button
          className="sf-playcircle"
          aria-label={t("studio.preview", title)}
          aria-pressed={playing}
          onClick={onPreview}
        >
          {playing ? <Square /> : <Play />}
        </button>
      </div>
      <div className="sf-cardcopy">
        <h2>
          {music ? <Music2 /> : <AudioLines />}
          {t(music ? "studio.music" : "studio.sfx")}
        </h2>
        <p>{t(music ? "studio.musicHint" : "studio.sfxHint")}</p>
        <div className="sf-cardbase">
          <small>
            {music ? <Repeat2 /> : <Clock3 />}
            {music
              ? "13.33 " + t("studio.loopMusic")
              : "1.20 " + t("studio.sec")}
          </small>
          <Button onClick={onStart}>
            <ArrowUpRight />
            {t("studio.use")}
          </Button>
        </div>
      </div>
    </article>
  );
}
export default function Studio() {
  const lang = useLanguage();
  const [recent, setRecent] = useState(readRecent),
    [screen, setScreen] = useState<Screen>(() =>
      route().view === "editor" ? "editor" : "home",
    );
  const [entry, setEntry] = useState<Entry>(() => ({
      key:
        route().view === "editor" && route().id.startsWith("studio-editor-")
          ? route().id
          : "current",
    })),
    [work, setWork] = useState<CrateWork | null>(null);
  const [prefs, setPrefs] = useState(false),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [offline, setOffline] = useState(false);
  const [legacy, setLegacy] = useState(() => {
    try {
      return editorWorks();
    } catch {
      return [];
    }
  });
  const fileRef = useRef<HTMLInputElement>(null),
    recordRef = useRef<HTMLInputElement>(null),
    timer = useRef(0);
  const report = useCallback((key: string) => {
    setMessage(key);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(""), 4000);
  }, []);
  const audio = useStudioAudio(report);
  const village = useMemo(villageProject, [lang]),
    crate = useMemo(
      () => crateProject(defaultCrate, t("studio.crate")),
      [lang],
    );
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
    let active = true;
    const check = async () => {
      try {
        const cached=!!navigator.serviceWorker.controller && !!(await caches.match(scWasmUrl));
        if(active)setOffline(cached);
      } catch { if(active)setOffline(false); }
    };
    navigator.serviceWorker.addEventListener("controllerchange",check);
    navigator.serviceWorker
      .register(new URL("studio-sw.js", document.baseURI))
      .then(() => navigator.serviceWorker.ready)
      .then(check)
      .catch(() => {});
    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener("controllerchange",check);
    };
  }, []);
  function change(next: CrateWork) {
    setWork(next);
    try {
      remember(next);
      setRecent(recentWorks());
    } catch {
      report("studio.draftError");
    }
  }
  function navigate(next: Screen, id = "") {
    audio.stop();
    setPrefs(false);
    setScreen(next);
    const hash = "#" + next + (id ? "/" + id : "");
    if (location.hash !== hash) history.pushState(null, "", hash);
  }
  function openWork(next: CrateWork) {
    change(next);
    navigate("crate", next.id);
  }
  function indexEditor(key: string, name: string) {
    try {
      rememberEditor({ id: key, name });
      setLegacy(editorWorks());
    } catch {
      report("studio.draftError");
    }
  }
  async function classic(
    project?: Project,
    panel?: Entry["panel"],
    key = project ? "studio-editor-" + uid() : "current",
  ) {
    if (project) {
      try {
        await writeDraft(project, key);
      } catch {
        report("studio.draftError");
        return;
      }
      indexEditor(key, project.name);
    }
    setEntry({ project, panel, key });
    navigate("editor", key === "current" ? "" : key);
  }
  useEffect(() => {
    const restore = () => {
      const { view, id } = route();
      audio.stop();
      setPrefs(false);
      if (view === "crate") {
        const list = readRecent(),
          found = id ? list.find((w) => w.id === id) : list[0];
        if (found) {
          setWork(found);
          setScreen("crate");
          return;
        }
      }
      if (view === "editor")
        setEntry({ key: id.startsWith("studio-editor-") ? id : "current" });
      setScreen(
        view === "editor" ? "editor" : view === "works" ? "works" : "home",
      );
    };
    window.addEventListener("hashchange", restore);
    return () => window.removeEventListener("hashchange", restore);
  }, [work]);
  useEffect(() => {
    const { view, id } = route();
    if (view === "crate") {
      const list = readRecent(),
        found = id ? list.find((w) => w.id === id) : list[0];
      if (found) {
        setWork(found);
        setScreen("crate");
      }
    } else if (view === "works") setScreen("works");
    return () => clearTimeout(timer.current);
  }, []);
  async function importFile(file: File | undefined, recording = false) {
    if (!file) return;
    setBusy(true);
    try {
      if (!recording) {
        const project = await readProjectFile(file),
          recipe = readCrate(project);
        if (recipe) openWork(newWork(project.name, recipe));
        else classic(project);
      } else {
        if (file.size > MAX_ASSET_BYTES) throw Error("error.fileSize");
        const decoder = new AudioPlayer();
        try {
          const buffer = await decoder.decode(await file.arrayBuffer());
          const count = Math.min(2, buffer.numberOfChannels);
          if (
            buffer.length > MAX_SAMPLE_FRAMES ||
            buffer.length * count * 4 > MAX_ASSET_BYTES
          )
            throw Error("error.budget");
          const name = file.name.slice(0, 120);
          const asset = {
            id: uid(),
            name,
            sampleRate: buffer.sampleRate,
            channels: Array.from({ length: count }, (_, i) =>
              encodeSamples(buffer.getChannelData(i)),
            ),
          };
          classic(
            recordingProject(
              {
                schema: "momo.recording/v1",
                asset,
                rootMidi: null,
                tuneCents: 0,
                gainDb: 0,
                releaseSeconds: 0.12,
              },
              name,
            ),
          );
        } finally {
          decoder.dispose();
        }
      }
    } catch (e) {
      report(
        e instanceof Error &&
          ["error.fileSize", "error.budget"].includes(e.message)
          ? e.message
          : "error.project",
      );
    } finally {
      setBusy(false);
    }
  }
  if (screen === "editor")
    return (
      <Suspense fallback={<p>{t("studio.classic")}…</p>}>
        <FullEditor
          key={entry.key}
          initialProject={entry.project}
          draftKey={entry.key}
          initialPanel={entry.panel} offline={offline}
          onHome={(p) => {
            if (entry.key !== "current") indexEditor(entry.key, p.name);
            navigate("home");
          }}
        />
      </Suspense>
    );
  const editor = screen === "crate" && work;
  const nav = (
    text: string,
    icon: React.ReactNode,
    action: () => void,
    on = false,
  ) => (
    <button
      className={"sf-nav " + (on ? "on" : "")}
      aria-current={on ? "page" : undefined}
      onClick={action}
    >
      {icon}
      {t(text)}
    </button>
  );
  const rows = screen === "works" ? recent : recent.slice(0, 3);
  return (
    <div className="sf-studio">
      <header className="sf-header">
        <button className="sf-brand" onClick={() => navigate("home")}>
          <span>
            <AudioLines />
          </span>
          MomoSoundForge
        </button>
        <span className="sf-breadcrumb">
          {t(editor ? "studio.works" : "studio.space")}
          {editor && (
            <>
              <ChevronRight />
              {work.name}
            </>
          )}
        </span>
        <span className="sf-offline">
          <i />
          {t(offline ? "studio.offline" : "studio.local")}
        </span>
        {!editor && (
          <button disabled={busy} onClick={() => fileRef.current?.click()}>
            <FolderOpen />
            {t("studio.open")}
          </button>
        )}
      </header>
      <div className="sf-layout">
        <aside className="sf-rail">
          <small>{t("studio.space")}</small>
          {nav(
            "studio.home",
            <House />,
            () => navigate("home"),
            screen === "home",
          )}
          {nav(
            "studio.works",
            <FolderClosed />,
            () => navigate("works"),
            screen === "works" || !!editor,
          )}
          {nav("studio.library", <LibraryBig />, () =>
            classic(undefined, "library"),
          )}
          {recent.length > 0 && (
            <div className="sf-railrecent">
              <small>{t("studio.recent")}</small>
              {recent.slice(0, 3).map((w) => (
                <button key={w.id} onClick={() => openWork(w)}>
                  <i />
                  {w.name}
                </button>
              ))}
            </div>
          )}
          <button className="sf-settings" onClick={() => setPrefs(true)}>
            <Settings2 />
            {t("studio.settings")}
          </button>
        </aside>
        <main className="sf-main">
          {editor ? (
            <CrateEditor
              key={work.id}
              work={work}
              change={change}
              report={report}
            />
          ) : (
            <div className="sf-home">
              <div className="sf-title">
                <div>
                  <h1>
                    {t(screen === "works" ? "studio.works" : "studio.title")}
                  </h1>
                  {screen === "home" && <p>{t("studio.intro")}</p>}
                </div>
                <div className="sf-actions">
                  <button
                    disabled={busy}
                    onClick={() => recordRef.current?.click()}
                  >
                    <Mic />
                    {t("studio.import")}
                  </button>
                  <button
                    onClick={() => classic(makeProject(t("file.untitled")))}
                  >
                    <CirclePlus />
                    {t("studio.blank")}
                  </button>
                </div>
              </div>
              {screen === "home" && (
                <div className="sf-cards">
                  <HomeCard
                    playing={audio.playing === "crate"}
                    onPreview={() => void audio.audition("crate", crate)}
                    onStart={() => openWork(newWork(t("studio.crate")))}
                  />
                  <HomeCard
                    music
                    playing={audio.playing === "village"}
                    onPreview={() => void audio.audition("village", village)}
                    onStart={() => classic(village, "notes")}
                  />
                </div>
              )}
              <div className="sf-panelhead sf-rec-title">
                <h2>
                  {t(screen === "works" ? "studio.recent" : "studio.continue")}
                </h2>
                {screen === "home" && recent.length > 0 && (
                  <button onClick={() => navigate("works")}>
                    {t("studio.all")}
                    <ArrowRight />
                  </button>
                )}
              </div>
              <div className="sf-recent">
                {rows.map((w) => (
                  <button
                    className="sf-row"
                    key={w.id}
                    onClick={() => openWork(w)}
                  >
                    <i className="sf-wood" />
                    <span>
                      <b>{w.name}</b>
                      <small>
                        {t("studio.sfx")} ·{" "}
                        {t(
                          w.current.filled
                            ? "studio.filled"
                            : "studio.unfilled",
                        )}
                      </small>
                    </span>
                    <em>
                      {t("studio.resume")} <ArrowRight />
                    </em>
                  </button>
                ))}
                {(screen === "works" ? legacy : legacy.slice(0, 3)).map((w) => (
                  <button
                    key={w.id}
                    className="sf-row"
                    onClick={() => void classic(undefined, undefined, w.id)}
                  >
                    <FolderOpen />
                    <span>
                      <b>{w.name}</b>
                      <small>{t("studio.classic")}</small>
                    </span>
                    <em>
                      {t("studio.resume")} <ArrowRight />
                    </em>
                  </button>
                ))}
                {!rows.length && !legacy.length && <p>{t("studio.empty")}</p>}
              </div>
              <button className="sf-classic" onClick={() => classic()}>
                {t("studio.classic")} <ArrowUpRight />
              </button>
            </div>
          )}
        </main>
      </div>
      <input
        hidden
        ref={fileRef}
        type="file"
        accept=".soundforge"
        onChange={(e) => {
          void importFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        hidden
        ref={recordRef}
        type="file"
        accept="audio/*"
        onChange={(e) => {
          void importFile(e.target.files?.[0], true);
          e.target.value = "";
        }}
      />
      {prefs && (
        <dialog
          open
          className="sf-prefs"
          aria-label={t("studio.settings")}
          onKeyDown={(e) => {
            if (e.key === "Escape") setPrefs(false);
          }}
        >
          <div className="sf-panelhead">
            <h2>{t("studio.settings")}</h2>
            <button
              autoFocus
              aria-label={t("studio.close")}
              onClick={() => setPrefs(false)}
            >
              <X />
            </button>
          </div>
          <LanguagePreferences />
          <AppearancePreferences />
        </dialog>
      )}
      {message && (
        <div className="sf-toast" role="status">
          {t(message)}
        </div>
      )}
    </div>
  );
}
