import { useEffect, useRef, useState } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
} from "@momo/workbench/react";
import { SoundLibrary } from "../SoundLibrary";
import { decodeAudioFile } from "../audio";
import { t } from "../i18n";
import { makeProject, type Project } from "../model";
import type { ResourceKind } from "../soundResources";
import { listEditorDrafts, type EditorDraft } from "../storage";
import { useStudioAudio } from "./useStudioAudio";

export type LibrarySelection = { project: Project; kind?: ResourceKind };

export default function StudioLibrary({
  onAdd,
}: {
  onAdd: (sound: LibrarySelection, draftKey?: string) => Promise<void>;
}) {
  // Resource editors need a stable scope while open. This object is never saved as a draft.
  const [scope] = useState(() => makeProject(t("studio.library")));
  const [destination, setDestination] = useState<{
    sound: LibrarySelection;
    drafts: EditorDraft[];
  } | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const audio = useStudioAudio((key) => setError(t(key)), false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function selectDestination(project: Project, kind?: ResourceKind) {
    const drafts = await listEditorDrafts().catch(() => []);
    if (!alive.current) return;
    const sound = { project, kind };
    if (!drafts.length) return onAdd(sound);
    setError("");
    setDestination({ sound, drafts });
  }
  async function add(key?: string) {
    if (!destination || adding) return;
    setAdding(true);
    try {
      await onAdd(destination.sound, key);
    } catch {
      if (alive.current) setError(t("studio.draftError"));
    } finally {
      if (alive.current) setAdding(false);
    }
  }
  return (
    <section className="creation-library">
      {error && !destination && <p role="alert">{error}</p>}
      <SoundLibrary
        standalone
        project={scope}
        ready
        playback={audio.playing}
        pendingPlayback={audio.audible ? null : audio.playing}
        onPreview={(p, key) => void audio.audition(key, p)}
        onStop={audio.stop}
        onPrepareAudition={() => {
          void audio.player.prepare().catch(() => {});
        }}
        onAudition={(getAudio, key, signal) =>
          void audio.audition(key, getAudio, false, false, signal)
        }
        onRender={(p) => audio.renderer.render(p)}
        onImportAudio={async (file) =>
          (await decodeAudioFile(audio.player, file)).asset
        }
        onInsert={selectDestination}
      />
      {destination && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !adding) setDestination(null);
          }}
        >
          <DialogContent className="resource-dialog library-destination">
            <DialogTitle>
              {t("resources.addDestination", destination.sound.project.name)}
            </DialogTitle>
            <Button disabled={adding} onClick={() => void add()}>
              {t("file.new")}
            </Button>
            {destination.drafts.map((d) => (
              <Button
                variant="outline"
                key={d.id}
                disabled={adding}
                onClick={() => void add(d.id)}
              >
                {d.name}
              </Button>
            ))}
            {error && <p role="alert">{error}</p>}
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
