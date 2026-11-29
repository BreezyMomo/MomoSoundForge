import { noteSpan } from "./noteEditing";
import type { PlayerInput } from "./model";
import "./note-roll.css";

export function NotePreview({ layer, visibleDuration }: { layer: PlayerInput; visibleDuration: number }) {
  const notes = layer.player.score?.notes ?? [];
  if (!notes.length) return null;
  const low = Math.min(...notes.map((n) => n.midi));
  const high = Math.max(...notes.map((n) => n.midi));
  return (
    <div
      className="note-roll compact"
      aria-hidden="true"
      style={{ overflow: "hidden" }}
    >
      {notes.map((note) => {
        const span = noteSpan(layer, note, visibleDuration);
        return (
          <span
            key={note.id}
            className="roll-note-preview"
            style={{
              left: span.start * 100 + "%",
              width: span.width * 100 + "%",
              top: ((high - note.midi + 0.5) / (high - low + 1)) * 90 + "%",
              opacity: 0.45 + (note.velocity / 127) * 0.55,
            }}
          />
        );
      })}
    </div>
  );
}
