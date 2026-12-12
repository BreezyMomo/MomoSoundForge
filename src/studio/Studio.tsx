import scWasmUrl from "supersonic-scsynth-core/wasm/clockwork-scsynth.wasm?url";
import soundFontWasmUrl from "../soundfont/fluidsynth-2.6.3.wasm?url";
import { useEffect, useRef, useState } from "react";
import App from "../App";
import { t, useLanguage } from "../i18n";
import { uid } from "../model";
import { listEditorDrafts, writeDraft } from "../storage";
import { crateProject } from "./crate";
import { recentWorks } from "./sessions";
import { StudioMonitor } from "./useStudioAudio";
import {
  lastEditor,
  readDirection,
  toolForHash,
  workspaceRoute,
  type WorkspaceTarget,
  type WorkspaceTool,
} from "./workspace";
import "./studio.css";
import "./workspace.css";

type Entry = WorkspaceTarget & {
  key: string;
  welcome?: boolean;
  tool?: WorkspaceTool;
  restoreError?: boolean;
};

function useOfflineStatus() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
    let active = true;
    const check = async () => {
      try {
        const cached =
          !!navigator.serviceWorker.controller &&
          !!(await caches.match(scWasmUrl)) &&
          !!(await caches.match(soundFontWasmUrl));
        if (active) setOffline(cached);
      } catch {
        if (active) setOffline(false);
      }
    };
    navigator.serviceWorker.addEventListener("controllerchange", check);
    navigator.serviceWorker
      .register(new URL("studio-sw.js", document.baseURI))
      .then(() => navigator.serviceWorker.ready)
      .then(check)
      .catch(() => {});
    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener("controllerchange", check);
    };
  }, []);
  return offline;
}

const newDraftKey = () => "studio-editor-" + uid();
export default function Studio() {
  const lang = useLanguage();
  const [entry, setEntry] = useState<Entry>();
  const [monitor, setMonitor] = useState(0.7);
  const version = useRef(0);
  const offline = useOfflineStatus();
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Resolve the first visit only. The mounted editor handles subsequent navigation
  // so browser history goes through the same save check as the project chooser.
  useEffect(() => {
    async function restore() {
      const token = ++version.current,
        hash = location.hash;
      try {
        const drafts = await listEditorDrafts();
        if (token !== version.current) return;
        const { key, tool, missing } = workspaceRoute(
          hash,
          drafts,
          lastEditor(),
        );
        if (hash.startsWith("#crate/")) {
          const old = recentWorks().find((w) => w.id === hash.slice(7));
          if (old) {
            const project = crateProject(old.current, old.name),
              next = newDraftKey();
            await writeDraft(project, next);
            if (token !== version.current) return;
            history.replaceState(null, "", "#editor/" + next);
            setEntry({ key: next, project });
            return;
          }
        }
        if (key) {
          history.replaceState(null, "", "#editor/" + key);
          setEntry({ key, tool, direction: readDirection(key) });
        } else {
          history.replaceState(null, "", "#editor");
          setEntry({
            key: newDraftKey(),
            welcome: true,
            restoreError: missing,
            tool: tool === "new" ? undefined : tool,
          });
        }
      } catch {
        if (token !== version.current) return;
        const tool = toolForHash(hash);
        history.replaceState(null, "", "#editor");
        setEntry({
          key: newDraftKey(),
          welcome: true,
          restoreError: true,
          tool: tool === "new" ? undefined : tool,
        });
      }
    }
    void restore();
    return () => {
      version.current++;
    };
  }, []);

  async function open(target: WorkspaceTarget, replace = false) {
    const token = ++version.current;
    const key = target.key ?? newDraftKey();
    let stored = true;
    if (target.project) {
      // With storage restricted, the editor can still open and download a project.
      try {
        await writeDraft(target.project, key);
      } catch {
        stored = false;
      }
    } else if (!(await listEditorDrafts()).some((d) => d.id === key)) {
      throw new Error("studio.draftError");
    }
    if (token !== version.current) return;
    const direction = target.direction ?? readDirection(key);
    const hash = stored ? "#editor/" + key : "#editor";
    if (replace || location.hash === "#editor")
      history.replaceState(null, "", hash);
    else history.pushState(null, "", hash);
    setEntry({ ...target, key, direction });
  }
  if (!entry) return <p role="status">{t("workspace.loading")}</p>;
  return (
    <StudioMonitor.Provider value={monitor}>
      <App
        key={entry.key}
        monitor={monitor}
        setMonitor={setMonitor}
        initialProject={entry.project}
        initialOrigin={entry.origin}
        initialInsert={entry.insert}
        draftKey={entry.key}
        initialPanel={entry.notes ? "notes" : undefined}
        offline={offline}
        welcome={entry.welcome}
        initialTool={entry.tool}
        direction={entry.direction}
        restoreError={entry.restoreError}
        onSwitch={open}
      />
    </StudioMonitor.Provider>
  );
}
