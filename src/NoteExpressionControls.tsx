import { Button, Field, FieldLabel, WorkbenchChoice, WorkbenchNumberInput } from "@momo/workbench/react";
import type { NoteEvent, SampleRegion } from "./instruments";
import { activeExpression, isNoteExpression, type NoteExpression } from "./noteExpression";
import { t } from "./i18n";

type Props = {
  note: NoteEvent;
  region?: SampleRegion;
  change: (expression?: NoteExpression) => void;
  audition: (note: NoteEvent) => void;
};

type Param = "slide" | "bend" | "vibrato" | "tremolo" | "swell" | "rate";
const parameters: [Param, number, number, number, number][] = [
  ["slide", -12, 12, 0.1, 100],
  ["bend", -12, 12, 0.1, 100],
  ["vibrato", 0, 100, 1, 1],
  ["tremolo", 0, 100, 1, 0.01],
  ["swell", -100, 100, 1, 0.01],
  ["rate", 2, 12, 0.1, 1],
];

const presets: [string, NoteExpression][] = [
  ["softRise", { swell: 0.7 }],
  ["softEnd", { swell: -0.65 }],
  ["swell", { curve: [[0, 0.45], [0.55, 1], [1, 0.5]] }],
  ["warm", { vibrato: 20 }],
  ["pulse", { tremolo: 0.45 }],
  ["scoop", { slide: -200 }],
  ["lift", { bend: 100 }],
];

export function NoteExpressionControls({note, region, change, audition}: Props) {
  const e = note.expression ?? {};
  const active = activeExpression(e);
  const playable = region && !region.fixedPitch && region.playback !== "one-shot";
  if (!playable && !note.expression) return null;
  const patch = (values: NoteExpression) => {
    const next = {...e, ...values};
    for (const key of Object.keys(next) as (keyof NoteExpression)[]) {
      if (next[key] === undefined || next[key] === 0) delete next[key];
    }
    if (!isNoteExpression(next)) return;
    change(Object.keys(next).length ? next : undefined);
  };
  const matches = (fields: NoteExpression) => Object.entries(fields)
    .every(([key, value]) => JSON.stringify(e[key as keyof NoteExpression]) === JSON.stringify(value));
  return (
    <details className="note-expression">
      <summary>
        {t("note.expression.title")}
        {active && <small>{t(playable ? "note.expression.active" : "note.expression.paused")}</small>}
      </summary>
      {!playable ? <p className="field-help">{t("note.expression.hit")}</p> : <>
        <Field>
          <FieldLabel>{t("note.expression.touch")}</FieldLabel>
          <WorkbenchChoice
            label={t("note.expression.touch")}
            value={e.touch ?? "normal"}
            items={["normal", "legato", "staccato"].map(value => ({
              value, label: t("note.expression." + value),
            }))}
            onValueChange={value => patch({ touch: value === "normal" ? undefined : value as NoteExpression["touch"] })}
          />
        </Field>
        <div className="note-expression-chips">
          {presets.map(([id, fields]) => (
            <Button key={id} variant="outline" aria-pressed={matches(fields)}
              onClick={() => patch(matches(fields)
                ? Object.fromEntries(Object.keys(fields).map(k => [k, undefined])) : fields)}
            >{t("note.expression." + id)}</Button>
          ))}
        </div>
        <details>
          <summary>{t("note.expression.detail")}</summary>
          <div className="basic-note-fields">
            {parameters.map(([key, min, max, step, factor]) => {
              const label = t("note.expression.param." + key);
              return (
                <Field key={key}>
                  <FieldLabel>{label}</FieldLabel>
                  <WorkbenchNumberInput label={label} min={min} max={max} step={step}
                    value={Number(((e[key] ?? (key === "rate" ? 5.5 : 0)) / factor).toFixed(4))}
                    onValueCommit={value => patch({ [key]: value * factor })} />
                </Field>
              );
            })}
          </div>
          <p className="field-help">{t("note.expression.hint")}</p>
          <GainCurve points={e.curve} onChange={curve => patch({ curve })} />
        </details>
      </>}
      <div className="note-expression-chips">
        {playable && <Button variant="outline" disabled={!active}
          onClick={() => audition({ ...note, expression: undefined })}>{t("note.expression.before")}</Button>}
        {playable && <Button variant="outline" onClick={() => audition(note)}>{t("note.expression.after")}</Button>}
        <Button variant="ghost" disabled={!note.expression}
          onClick={() => change(undefined)}>{t("note.expression.reset")}</Button>
      </div>
    </details>
  );
}

type Curve = NonNullable<NoteExpression["curve"]>;
function GainCurve({points, onChange}: {points?: Curve; onChange: (next?: Curve) => void}) {
  if (!points) return <Button variant="outline" onClick={() => onChange([[0, 1], [0.5, 1], [1, 1]])}>
    {t("note.expression.addCurve")}
  </Button>;
  const replace = (index: number, point: Curve[number]) => {
    const next = points.slice();
    next[index] = point;
    onChange(next);
  };
  function insert() {
    if (!points || points.length >= 8) return;
    const mid = points.slice(1).reduce((longest, p, i) =>
      p[0] - points[i][0] > points[longest][0] - points[longest - 1][0] ? i + 1 : longest, 1);
    const a = points[mid - 1], b = points[mid];
    const next = points.slice();
    next.splice(mid, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    onChange(next);
  }
  return <div className="note-expression-curve">
    <p className="field-help">{t("note.expression.curve")}</p>
    <svg viewBox="-3 -3 206 56" role="img" aria-label={t("note.expression.curve")}>
      <path d="M0 16.667 H200" stroke="var(--ui-muted)" strokeDasharray="2 3"/>
      <polyline points={points.map(([at, gain]) => [at * 200, 50 - gain * 50 / 1.5].join(",")).join(" ")}
        fill="none" stroke="currentColor" strokeWidth="1.6" />
      {points.map(([at, gain], i) => <circle key={i} cx={at * 200} cy={50 - gain * 50 / 1.5} r={2.3} fill="currentColor"/>)}
    </svg>
    {points.map(([at, gain], index) => {
      const fixed = index === 0 || index === points.length - 1;
      const positiveElsewhere = points.some((p, i) => i !== index && p[1] > 0);
      return <div className="note-expression-point" key={index}>
        <WorkbenchNumberInput label={t("note.expression.at", index + 1)} disabled={fixed}
          min={fixed ? 0 : Math.min(at * 100, points[index - 1][0] * 100 + 0.01)}
          max={fixed ? 100 : Math.max(at * 100, points[index + 1][0] * 100 - 0.01)}
          step={0.1} value={Number((at * 100).toFixed(5))} onValueCommit={v => replace(index, [v / 100, gain])}/>
        <WorkbenchNumberInput label={t("note.expression.level", index + 1)}
          min={positiveElsewhere ? 0 : Math.min(gain * 100, 1)}
          max={150} step={1} value={Number((gain * 100).toFixed(5))} onValueCommit={v => replace(index, [at, v / 100])}/>
        <Button variant="ghost" disabled={fixed || !positiveElsewhere} aria-label={t("note.expression.removePoint", index + 1)}
          onClick={() => onChange(points.filter((_, i) => i !== index))}>−</Button>
      </div>;
    })}
    <div className="note-expression-chips">
      <Button variant="outline" disabled={points.length >= 8} onClick={insert}>{t("note.expression.addPoint")}</Button>
      <Button variant="ghost" onClick={() => onChange()}>{t("note.expression.clearCurve")}</Button>
    </div>
  </div>;
}
