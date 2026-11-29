import { useEffect, useRef, useState } from "react";
import { Button, WorkbenchNumberInput } from "@momo/workbench/react";
import {
  parseProject,
  uid,
  type Project,
  type PlayerInput,
  type SampleAsset,
} from "./model";
import {
  emptyScore,
  importNoteEvents,
  scoreIssues,
  scoreRegions,
  noteEndSeconds,
  type Instrument,
  type Score,
} from "./instruments";
import { writePhrase } from "./phraseEditing";
import { download } from "./storage";
import { t } from "./i18n";
import "./score.css";

export function ScoreTools({
  project,
  layer,
  inst,
  onVoice,
  onChange,
}: {
  project: Project;
  layer: PlayerInput;
  inst?: Instrument;
  onVoice: (id: string) => void;
  onChange: (p: Project) => void;
}) {
  const score = layer.player.score!;
  const latestProject = useRef<Project | null>(project);
  latestProject.current = project;
  useEffect(() => {
    latestProject.current = project;
    return () => {
      latestProject.current = null;
    };
  }, [project]);
  const [error, setError] = useState("");
  const bundleInput = useRef<HTMLInputElement>(null),
    notesInput = useRef<HTMLInputElement>(null);
  const commit = (next: Score, assets = project.assets) => {
    try {
      const parsed = parseProject({
        ...project,
        assets,
        inputs: project.inputs.map((l) =>
          l.id === layer.id
            ? { ...l, player: { ...l.player, score: next } }
            : l,
        ),
      });
      const end = Math.max(0, ...next.notes.map((n) => n.start + n.duration));
      onChange(writePhrase(parsed, layer.id, next.notes, end));
      setError("");
      return true;
    } catch {
      setError(t("score.invalid"));
      return false;
    }
  };
  const importBundle = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > 34 * 1024 * 1024) throw Error();
      const raw = JSON.parse(await file.text()) as {
        schema: string;
        instrument: Instrument;
        assets: Record<string, SampleAsset>;
      };
      if (latestProject.current !== project) throw Error();
      if (raw.schema !== "momo.instrument/v1" || !raw.instrument || !raw.assets)
        throw Error();
      // Validate embedded audio before installing anything into the active document.
      const candidate = parseProject({
        ...project,
        controls: undefined,
        controlValues: undefined,
        inputs: [
          {
            ...layer,
            player: {
              ...layer.player,
              score: { ...emptyScore(), instruments: [raw.instrument] },
            },
          },
        ],
        assets: raw.assets,
      });
      const mapping = new Map(
        Object.keys(candidate.assets).map((id) => [id, uid()]),
      );
      const assets = {
        ...project.assets,
        ...Object.fromEntries(
          Object.values(candidate.assets).map((a) => [
            mapping.get(a.id)!,
            { ...a, id: mapping.get(a.id)! },
          ]),
        ),
      };
      if (score.instruments.some((i) => i.id === raw.instrument.id))
        throw Error();
      const imported = {
        ...raw.instrument,
        id: raw.instrument.id,
        regions: raw.instrument.regions.map((r) => ({
          ...r,
          assetId: r.synth ? "" : mapping.get(r.assetId)!,
          releaseAssetId: r.releaseAssetId
            ? mapping.get(r.releaseAssetId)
            : undefined,
        })),
      };
      if (
        commit(
          { ...score, instruments: [...score.instruments, imported] },
          assets,
        )
      ) {
        onVoice(imported.id);
      }
    } catch {
      setError(t("score.invalid"));
    }
  };
  const importNotes = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > 256 * 1024) throw Error();
      const raw = JSON.parse(await file.text());
      if (latestProject.current !== project) throw Error();
      const next = importNoteEvents(
        raw,
        score,
        inst?.id ?? "",
        inst?.regions[0]?.articulation ?? "sustain",
      );
      commit(next);
    } catch {
      setError(t("score.invalid"));
    }
  };
  const choices = scoreRegions(score, layer.player.noiseSeed);
  const issues = scoreIssues(
    score,
    project.assets,
    layer.player.duration,
    layer.player.noiseSeed,
  );
  const fitNotes = () => {
    const duration = Math.max(
      0.1,
      ...score.notes.map((n) =>
        noteEndSeconds(n, choices.get(n.id), project.assets, score.bpm),
      ),
    );
    onChange({
      ...project,
      duration: Math.max(project.duration, layer.start + duration),
      inputs: project.inputs.map((l) =>
        l.id === layer.id
          ? {
              ...l,
              duration,
              sourceStart: 0,
              sourceEnd: duration,
              speed: 1,
              player: {
                ...l.player,
                duration,
              },
            }
          : l,
      ),
    });
  };

  return (
    <details className="grid-tools">
      <summary>{t("grid.tools")}</summary>
      <div className="phrase-toolbar">
        <label>
          BPM{" "}
          <WorkbenchNumberInput
            label="BPM"
            value={score.bpm}
            min={20}
            max={300}
            step={1}
            onValueCommit={(bpm) => commit({ ...score, bpm })}
          />
        </label>
        <Button
          variant="outline"
          disabled={!score.notes.length}
          onClick={fitNotes}
        >
          {t("score.fit")}
        </Button>
        <Button
          variant="outline"
          disabled={!inst}
          onClick={() => notesInput.current?.click()}
        >
          {t("score.importNotes")}
        </Button>
        <Button
          variant="outline"
          onClick={() =>
            download(
              JSON.stringify(
                {
                  schema: "momo.note-events/v1",
                  bpm: score.bpm,
                  notes: score.notes,
                },
                null,
                2,
              ),
              "notes.json",
              "application/json",
            )
          }
        >
          {t("score.exportNotes")}
        </Button>
        <Button
          variant="outline"
          disabled={score.instruments.length >= 8}
          onClick={() => bundleInput.current?.click()}
        >
          {t("score.importInstrument")}
        </Button>
        <input
          hidden
          type="file"
          ref={notesInput}
          accept=".json"
          onChange={(e) => {
            void importNotes(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <input
          hidden
          type="file"
          ref={bundleInput}
          accept=".json,.sfinstrument"
          onChange={(e) => {
            void importBundle(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {issues.slice(0, 12).map((issue, i) => (
        <p key={i} className="field-help">
          {t(issue.key)}
        </p>
      ))}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
