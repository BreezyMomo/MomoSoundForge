import scWasmUrl from "supersonic-scsynth-core/wasm/clockwork-scsynth.wasm?url";
import soundFontWasmUrl from "../soundfont/fluidsynth-2.6.3.wasm?url";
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
  Map as MapIcon,
  Mic,
  Play,
  Repeat2,
  Settings2,
  Square,
  X,
} from "lucide-react";
import { Button } from "@momo/workbench/react";
import { AppearancePreferences } from "../AppearancePreferences";
import { LanguagePreferences } from "../LanguagePreferences";
import { AudioPlayer, decodeAudioFile } from "../audio";
import { t, useLanguage } from "../i18n";
import {
  makeProject,
  uid,
  type Project,
} from "../model";
import type { ResourceOrigin } from "../resourceOrigin";
import { recordingProject } from "../recordingDefinition";
import { readProjectFile } from "../resourcePackage";
import { isEditorDraftId, listEditorDrafts, writeDraft, type EditorDraft } from "../storage";
import { crateProject, defaultCrate, readCrate } from "./crate";
import CrateEditor from "./CrateEditor";
import {
  newWork,
  recentWorks,
  remember,
  type CrateWork,
} from "./sessions";
import { villageProject } from "./village";
import { useStudioAudio } from "./useStudioAudio";
import "./studio.css";

import type { LibrarySelection } from "./StudioLibrary";

const StudioLibrary = lazy(() => import("./StudioLibrary"));
const EmotionMap = lazy(() => import("./EmotionMap"));
const FullEditor = lazy(() => import("../App"));
type Screen = "home" | "crate" | "works" | "editor" | "library" | "emotion-map";
type Entry = { insert?:LibrarySelection; visit?: string; project?: Project; origin?:ResourceOrigin; panel?: "notes" | "library"; key: string };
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
  onReferences,
}: {
  music?: boolean;
  playing: boolean;
  onPreview: () => void;
  onStart: () => void;
  onReferences?: () => void;
}) {
  const title = t(music ? "studio.village" : "studio.crate");
  return (
    <article className="sf-card" aria-label={title}>
      <div className={"sf-cover " + (music ? "sf-village" : "sf-wood")}>
        <div>
          <small>{t(music ? "studio.musicExample" : "studio.sfxExample")}</small>
          <h2>{title}</h2>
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
        <p>{t(music ? "studio.musicHint" : "studio.sfxHint")}</p>
        {onReferences && <Button onClick={onReferences}><MapIcon/>{t("mood.pickReferences")}</Button>}
        <div className="sf-cardbase">
          <small>
            {music ? <Repeat2 /> : <Clock3 />}
            {music
              ? "13.33 " + t("studio.loopMusic")
              : "1.20 " + t("studio.sec")}
          </small>
          <Button onClick={onStart}>
            <ArrowUpRight />
            {t(music ? "studio.music" : "studio.editCrateExample")}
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
      route().view === "emotion-map" ? "emotion-map" : route().view === "editor" ? "editor" : route().view === "library" ? "library" : "home",
    );
  const [entry, setEntry] = useState<Entry>(() => ({
      key: isEditorDraftId(route().id) && route().id !== "current" ? route().id : "",
    })),
    [work, setWork] = useState<CrateWork | null>(null);
  const [prefs, setPrefs] = useState(false),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [offline, setOffline] = useState(false);
  const [drafts, setDrafts] = useState<EditorDraft[]>([]);
  const fileRef = useRef<HTMLInputElement>(null),
    recordRef = useRef<HTMLInputElement>(null),
    timer = useRef(0);
  const report = useCallback((key: string) => {
    setMessage(key);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(""), 4000);
  }, []);
  const audio = useStudioAudio(report, screen === "crate");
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
        const cached=!!navigator.serviceWorker.controller && !!(await caches.match(scWasmUrl)) && !!(await caches.match(soundFontWasmUrl));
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
  async function classic(project?:Project, panel?:Entry["panel"], key?:string, origin?:ResourceOrigin, insert?:LibrarySelection) {
    try {
      if (!project && !key) key = (await listEditorDrafts())[0]?.id;
      if (!key) {
        key = "studio-editor-" + uid();
        project ??= makeProject(t("file.untitled"));
      }
      if (project) await writeDraft(project,key);
      setEntry({project,panel,key,origin,insert});
      navigate("editor",key);
    } catch (error) {
      if (screen === "editor") throw error;
      if (screen === "library") throw Error("studio.draftError");
      report("studio.draftError");
    }
  }
  useEffect(() => {
    let active = true;
    if (screen !== "editor") {
      listEditorDrafts().then(rows => { if (active) setDrafts(rows); }).catch(() => report("studio.draftError"));
    } else if (!entry.key) {
      // Old direct editor links resume an indexed draft or start an independent one.
      listEditorDrafts().then(async rows => {
        if (!active) return;
        const found = route().id === "current" ? rows.find(w=>w.id==="current") ?? rows[0] : rows[0];
        const key = found?.id ?? "studio-editor-" + uid();
        if (!found) await writeDraft(makeProject(t("file.untitled")),key);
        if (!active) return;
        history.replaceState(null,"","#editor/"+key);
        setEntry({key, panel:entry.panel});
      }).catch(() => { if (active) { report("studio.draftError"); setScreen("home"); } });
    }
    return () => { active = false; };
  }, [screen,entry.key,report]);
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
        setEntry({ visit:uid(), key: isEditorDraftId(id) && id !== "current" ? id : "" });
      setScreen(
        view === "editor" || view === "works" || view === "library" || view === "emotion-map" ? view : "home",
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
        else await classic(project);
      } else {
        const decoder = new AudioPlayer();
        try {
          const { asset } = await decodeAudioFile(decoder, file);
          const name = asset.name;
          await classic(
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
        {entry.key && <FullEditor
          key={entry.visit??entry.key} initialProject={entry.project} initialOrigin={entry.origin} initialInsert={entry.insert}
          draftKey={entry.key} initialPanel={entry.panel} offline={offline}
          onNewWork={(next, origin) => classic(next,undefined,undefined,origin)}
          onHome={() => navigate("home")}
        />}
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
  const works = [
    ...recent.map(w => ({
      id:w.id, name:w.name, updatedAt:Number.isFinite(w.updatedAt) ? w.updatedAt! : 0,
      description:t("studio.sfx")+" · "+t(w.current.filled ? "studio.filled" : "studio.unfilled"),
      crate:true, open:() => openWork(w),
    })),
    ...drafts.map(w => ({
      ...w, description:t(w.conflictCopy ? "studio.conflictCopy" : "studio.classic"), crate:false,
      open:() => void classic(undefined,undefined,w.id),
    })),
  ].sort((a,b) => b.updatedAt - a.updatedAt);
  const rows = screen === "works" ? works : works.slice(0, 3);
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
          {nav("studio.library", <LibraryBig />, () => navigate("library"), screen === "library")}
          {nav("mood.title", <MapIcon />, () => navigate("emotion-map"), screen === "emotion-map")}
          {works.length > 0 && (
            <div className="sf-railrecent">
              <small>{t("studio.recent")}</small>
              {works.slice(0, 3).map((w) => (
                <button key={w.id} onClick={w.open}>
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
          {screen === "emotion-map" ? <Suspense fallback={<p>{t("mood.loading")}</p>}>
            <EmotionMap/>
          </Suspense> : screen === "library" ? <Suspense fallback={<p>{t("studio.library")}…</p>}>
            <StudioLibrary audio={audio} onAdd={(sound,key)=>key
              ? classic(undefined,undefined,key,undefined,sound)
              : classic(sound.project,sound.kind==="instrument"?"notes":undefined)}/>
          </Suspense> : editor ? (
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
                  {screen === "home" && (
                    <Button className="sf-primary" onClick={() => navigate("library")}>
                      <AudioLines />{t("studio.sfx")}
                    </Button>
                  )}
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
                    onReferences={() => navigate("emotion-map")}
                  />
                </div>
              )}
              <div className="sf-panelhead sf-rec-title">
                <h2>
                  {t(screen === "works" ? "studio.recent" : "studio.continue")}
                </h2>
                {screen === "home" && works.length > 0 && (
                  <button onClick={() => navigate("works")}>
                    {t("studio.all")}
                    <ArrowRight />
                  </button>
                )}
              </div>
              <div className="sf-recent">
                {rows.map(w => (
                  <button className="sf-row" key={w.id} onClick={w.open}>
                    {w.crate ? <i className="sf-wood" /> : <FolderOpen />}
                    <span><b>{w.name}</b><small>{w.description}</small></span>
                    <em>{t("studio.resume")} <ArrowRight /></em>
                  </button>
                ))}
                {!rows.length && <p>{t("studio.empty")}</p>}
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
