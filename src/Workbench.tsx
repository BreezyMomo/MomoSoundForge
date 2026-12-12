import {
  useLayoutEffect,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { createDockWorkspace, type DockWorkspace } from "@momo/workbench/dock";
import { mountDockMenu } from "@momo/workbench/react";
import { appearance } from "./AppearancePreferences";
import {
  createSoundLayout,
  SOUND_PANELS as panels,
  SOUND_TASK_LAYOUTS,
} from "./workbenchLayout";
import { t, language } from "./i18n";
import "@momo/workbench/dock.css";
import "@momo/workbench/motion.css";

// Reparenting a portal resets native scroll offsets. Keep the same part of
// the timeline in view even when the new layout has a different lane width.
function captureEditorScroll(editor: HTMLElement) {
  const positions = [editor, ...editor.querySelectorAll<HTMLElement>(".timeline-navigation, .grid-pitch-list")]
    .map(element => ({
      element, top: element.scrollTop,
      fraction: element.scrollLeft / Math.max(1, element.scrollWidth - element.clientWidth),
    }));
  return () => {
    for (const { element, top, fraction } of positions) {
      if (!element.isConnected) continue;
      element.scrollTop = top;
      element.scrollLeft = fraction * (element.scrollWidth - element.clientWidth);
    }
  };
}

export function Workbench({
  contents,
  menuHost,
  managerRef,
  onInspectorVisibility,
  noteFocus,
  focused = false,
  starting = false,
  onMessage,
}: {
  contents: Record<(typeof panels)[number]["id"], ReactNode>;
  menuHost: RefObject<HTMLDivElement | null>;
  managerRef: RefObject<DockWorkspace | null>;
  onInspectorVisibility: (visible: boolean) => void;
  noteFocus: boolean;
  focused?: boolean;
  starting?: boolean;
  onMessage: (message: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    notify = useRef(onMessage);
  const [compact, setCompact] = useState(
    () => matchMedia("(max-width:900px)").matches,
  );
  const previousPanel = useRef<string | null>(null);
  const restoreScroll = useRef<(() => void) | null>(null);
  const previousLayout = useRef<{ key: string; settings: ReturnType<DockWorkspace["state"]> } | null>(null);
  useEffect(() => {
    const query = matchMedia("(max-width:900px)");
    const change = () => setCompact(query.matches);
    change();
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  notify.current = onMessage;
  const containers = useMemo(
    () =>
      Object.fromEntries(
        panels.map(({ id }) => {
          const node = document.createElement("div");
          node.className = `sound-panel sound-${id}`;
          return [id, node];
        }),
      ),
    [],
  );
  useLayoutEffect(() => {
    if (!host.current || !menuHost.current) return;
    // Keep the same editor portal (including grid state and zoom) while the
    // surrounding workspace is suspended. Focus never saves a dock preset.
    if (focused) {
      host.current.appendChild(containers.editor);
      onInspectorVisibility(false);
      restoreScroll.current?.();
      restoreScroll.current = null;
      return () => {
        restoreScroll.current = captureEditorScroll(containers.editor);
        containers.editor.remove();
      };
    }
    const storageKey = `momo-sound-forge:layout:v1${compact ? ":compact" : ""}${starting ? ":start" : noteFocus ? ":notes" : ""}`;
    const model = createSoundLayout(compact, noteFocus, starting);
    const manager = createDockWorkspace({
      host: host.current,
      menuHost: menuHost.current,
      panels: containers,
      model,
      renderMenu: (options) =>
        mountDockMenu({ ...options, appearance, language }),
      storageKey,
      ui: { text: t, format: t, onLanguageChange: language.onLanguageChange },
      menuPresets: [...SOUND_TASK_LAYOUTS],
      onMessage: (message) => notify.current(message),
      onVisibility: (id, visible) => { if (id === "inspector") onInspectorVisibility(visible); },
    });
    managerRef.current = manager;
    if (previousLayout.current?.key === storageKey) {
      manager.control([{ action: "restore", settings: previousLayout.current.settings }]);
    } else if (previousPanel.current) {
      const panel = previousPanel.current;
      if (manager.has(panel)) manager.show(panel);
      else if (panel === "video")
        manager.control([{ action: "preset", preset: panel }]);
    }
    restoreScroll.current?.();
    restoreScroll.current = null;
    return () => {
      restoreScroll.current = captureEditorScroll(containers.editor);
      previousLayout.current = { key: storageKey, settings: manager.state() };
      previousPanel.current = manager.active("video") ? "video" : "editor";
      manager.dispose();
      managerRef.current = null;
    };
  }, [containers, menuHost, managerRef, compact, noteFocus, starting, focused, onInspectorVisibility]);
  return (
    <>
      <div ref={host} className="workbench" aria-label="Momo Sound Forge" />
      {Object.entries(contents).map(([id, node]) =>
        createPortal(node, containers[id], id),
      )}
    </>
  );
}
