import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
} from "@momo/workbench/react";
import {
  ArrowRight,
  AudioLines,
  ChevronRight,
  FilePlus2,
  FolderOpen,
  Mic,
  Music2,
  Play,
  Square,
} from "lucide-react";
import { t, useLanguage } from "../i18n";
import { makeProject, type Project } from "../model";
import { listEditorDrafts, type EditorDraft } from "../storage";
import { crateProject, readCrate, updateCrateProject } from "./crate";
import { createCrateTemplate } from "./CrateTools";
import { newWork, recentWorks, type CrateWork } from "./sessions";
import { villageProject } from "./village";
import { effectRecipe, recipes } from "./effectRecipes";
import { Footprints, Swords, WandSparkles, Bomb, Gem } from "lucide-react";
import type {
  MusicDirection,
  WorkspaceTarget,
  WorkspaceTool,
} from "./workspace";

const EmotionMap = lazy(() => import("./EmotionMap"));
const CrateEditor = lazy(() => import("./CrateEditor"));
const StudioLibrary = lazy(() => import("./StudioLibrary"));

type Actions = {
  busy: boolean;
  browse: (tool: WorkspaceTool) => void;
  start: (target: WorkspaceTarget) => Promise<void>;
  open: () => void;
  importAudio: () => void;
  preview: (p: Project, id: string) => void;
  playing: string | null;
};

export function StartPanel({
  actions,
  embedded,
}: {
  actions: Actions;
  embedded?: boolean;
}) {
  const lang = useLanguage();
  const effects = useMemo(()=>recipes.map(id=>({
    id, project:effectRecipe(id,lang==="en"?"en":"zh"),
    Icon:({step:Footprints,sword:Swords,spell:WandSparkles,blast:Bomb,reward:Gem})[id],
  })),[lang]);
  const templates = useMemo(
    () => [
      {
        id: "crate",
        name: t("studio.crate"),
        hint: t("workspace.crateTemplate"),
        project: createCrateTemplate(),
      },
      {
        id: "village",
        name: t("studio.village"),
        hint: t("workspace.musicTemplate"),
        project: villageProject(),
      },
    ],
    [lang],
  );
  const { busy, browse, start, preview, playing } = actions;
  return (
    <section className="creation-start">
      {embedded && <h1>{t("workspace.start")}</h1>}
      <div className="creation-grid">
        <button
          className="creation-task"
          disabled={busy}
          onClick={() => browse("library")}
        >
          <AudioLines />
          <span>
            <b>{t("workspace.effects")}</b>
            <small>{t("workspace.effectsHint")}</small>
          </span>
          <ChevronRight />
        </button>
        <button
          className="creation-task"
          disabled={busy}
          onClick={() => browse("music")}
        >
          <Music2 />
          <span>
            <b>{t("workspace.music")}</b>
            <small>{t("workspace.musicHint")}</small>
          </span>
          <ChevronRight />
        </button>
      </div>
      <div className="creation-links">
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={actions.importAudio}
        >
          <Mic />
          {t("studio.import")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() =>
            void start({ project: makeProject(t("file.untitled")) }).catch(
              () => {},
            )
          }
        >
          <FilePlus2 />
          {t("studio.blank")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={actions.open}
        >
          <FolderOpen />
          {t("studio.open")}
        </Button>
      </div>
      <div className="creation-templates">
        <h2>{t("workspace.templates")}</h2>
      </div>
      <div className="recipe-list" role="group" aria-label={t("recipe.title")}>
        {effects.map(({id,project,Icon})=>{
          const key="template-"+id;
          return <div key={id}>
            <button disabled={busy} onClick={()=>void start({project}).catch(()=>{})}
              aria-label={t("workspace.useTemplate",project.name)}>
              <Icon size={17}/>{project.name}
            </button>
            <Button size="icon-sm" variant="ghost" disabled={busy} aria-pressed={playing===key}
              title={t("studio.preview",project.name)} aria-label={t("studio.preview",project.name)}
              onClick={()=>preview(project,key)}>{playing===key ? <Square size={13}/> : <Play size={13}/>}</Button>
          </div>;
        })}
      </div>
      <div className="creation-grid">
        {templates.map(({ id, name, hint, project }) => {
          const key = "template-" + id;
          return (
            <article
              key={id}
              className={
                "creation-template " +
                (id === "crate" ? "sf-wood" : "sf-village")
              }
            >
              <button
                className="creation-use"
                aria-label={t("workspace.useTemplate", name)}
                disabled={busy}
                onClick={() =>
                  void start({ project, notes: id === "village" }).catch(
                    () => {},
                  )
                }
              >
                <b>
                  {name} <ArrowRight />
                </b>
                <small>{hint}</small>
              </button>
              <button
                className="creation-preview"
                disabled={busy}
                aria-label={t("studio.preview", name)}
                aria-pressed={playing === key}
                onClick={() => preview(project, key)}
              >
                {playing === key ? <Square /> : <Play />}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function Works({
  actions,
  current,
  onClose,
}: {
  actions: Actions;
  current?: string;
  onClose: () => void;
}) {
  const [drafts, setDrafts] = useState<EditorDraft[]>();
  const [old, setOld] = useState<CrateWork[]>([]);
  const [failed, setFailed] = useState(false);
  const lang = useLanguage();
  useEffect(() => {
    let alive = true;
    void listEditorDrafts()
      .then((items) => {
        if (alive) setDrafts(items);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    try {
      setOld(recentWorks());
    } catch {
      /* Other drafts are still available. */
    }
    return () => {
      alive = false;
    };
  }, []);
  const date = new Intl.DateTimeFormat(lang, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const { busy, start } = actions;
  return (
    <div className="creation-works">
      <div className="creation-links">
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => actions.browse("new")}
        >
          <FilePlus2 />
          {t("workspace.new")}
        </Button>
        <Button variant="outline" disabled={busy} onClick={actions.open}>
          <FolderOpen />
          {t("studio.open")}
        </Button>
      </div>
      {failed ? (
        <p role="alert">{t("workspace.fetchFailed")}</p>
      ) : !drafts ? (
        <p role="status">{t("status.loading")}</p>
      ) : (
        !drafts.length && !old.length && <p>{t("workspace.noWorks")}</p>
      )}
      {drafts?.map((d) => (
        <button
          key={d.id}
          aria-current={current === d.id || undefined}
          className="creation-work"
          disabled={busy}
          onClick={() =>
            current === d.id
              ? onClose()
              : void start({ key: d.id }).catch(() => {})
          }
        >
          {d.summary?.music ? <Music2 /> : <AudioLines />}
          <span>
            <b>{d.name}</b>
            <small>
              {[
                d.conflictCopy ? t("studio.conflictCopy") : undefined,
                d.summary &&
                Number.isFinite(d.summary.duration) &&
                Number.isSafeInteger(d.summary.count)
                  ? t(
                      "workspace.info",
                      d.summary.count,
                      Number(d.summary.duration.toFixed(2)),
                    )
                  : t("workspace.draft"),
                d.summary?.loop && Number.isFinite(d.summary.loop)
                  ? t("workspace.loop", Number(d.summary.loop.toFixed(2)))
                  : undefined,
                d.updatedAt && Number.isFinite(new Date(d.updatedAt).getTime())
                  ? date.format(d.updatedAt)
                  : undefined,
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </span>
          {current === d.id ? t("workspace.current") : <ArrowRight />}
        </button>
      ))}
      {old.map((w) => (
        <button
          className="creation-work"
          key={w.id}
          disabled={busy}
          onClick={() =>
            void start({ project: crateProject(w.current, w.name) }).catch(
              () => {},
            )
          }
        >
          <AudioLines />
          <span>
            <b>{w.name}</b>
            <small>
              {t("studio.crate")} ·{" "}
              {t(w.current.filled ? "studio.filled" : "studio.unfilled")}
            </small>
          </span>
          <ArrowRight />
        </button>
      ))}
    </div>
  );
}

function Variations({
  project,
  apply,
  cancel,
}: {
  project: Project;
  apply: (p: Project) => void;
  cancel: () => void;
}) {
  const [work, change] = useState(() =>
    newWork(project.name, readCrate(project)!),
  );
  const [message, report] = useState("");
  return (
    <>
      <div className="sf-studio creation-body">
        <div className="sf-main">
          <CrateEditor
            work={work}
            change={change}
            baseProject={project}
            report={report}
          />
        </div>
      </div>
      <div className="creation-confirm">
        <span role="status">{message && t(message)}</span>
        <Button variant="outline" onClick={cancel}>
          {t("workspace.cancel")}
        </Button>
        <Button
          onClick={() => apply(updateCrateProject(project, work.current))}
        >
          {t("workspace.apply")}
        </Button>
      </div>
    </>
  );
}

type DialogProps = {
  tool: WorkspaceTool;
  actions: Actions;
  current?: string;
  direction?: MusicDirection;
  project: Project;
  onClose: () => void;
  apply: (p: Project) => void;
  error: string;
};
export function WorkspaceDialog({
  tool,
  actions,
  current,
  direction,
  project,
  onClose,
  apply,
  error,
}: DialogProps) {
  const fresh = useRef(tool === "new" || tool === "works");
  const title = {
    new: "workspace.new",
    works: "studio.works",
    music: "workspace.music",
    "emotion-map": "workspace.music",
    crate: "workspace.crate",
    library: "resources.title",
  }[tool];
  const large = tool !== "new" && tool !== "works";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !actions.busy) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className={"creation-dialog" + (large ? " creation-large" : "")}
      >
        <header className="creation-heading">
          <DialogTitle>{t(title)}</DialogTitle>
          <Button
            variant="ghost"
            disabled={actions.busy}
            size="sm"
            onClick={onClose}
          >
            {t("studio.close")}
          </Button>
        </header>
        {error && (
          <p className="creation-error" role="alert">
            {t(error)}
          </p>
        )}
        <Suspense fallback={<p role="status">{t("status.loading")}</p>}>
          {tool === "new" ? (
            <StartPanel actions={actions} />
          ) : tool === "works" ? (
            <Works actions={actions} current={current} onClose={onClose} />
          ) : tool === "crate" ? (
            <Variations project={project} apply={apply} cancel={onClose} />
          ) : tool === "library" ? (
            <StudioLibrary
              onAdd={(sound, key) =>
                actions.start(
                  key
                    ? { key, insert: sound }
                    : {
                        project: sound.project,
                        notes: sound.kind === "instrument",
                      },
                )
              }
            />
          ) : (
            <div className="sf-studio creation-body">
              <div className="sf-main">
                <EmotionMap
                  key={tool}
                  fresh={fresh.current}
                  initialDirection={direction}
                  initialExplore={tool === "emotion-map"}
                  onCreate={(project, direction) =>
                    actions.start({ project, direction })
                  }
                />
              </div>
            </div>
          )}
        </Suspense>
      </DialogContent>
    </Dialog>
  );
}
