import { Slider } from "@momo/workbench/react";
import { language } from "./i18n";
import type { SynthParameter } from "./synthesizers";

type Props = {
  parameter: SynthParameter;
  value: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
};

export function SynthParameterSlider({parameter:p, value, disabled, onChange, onCommit}: Props) {
  const logarithmic = p.scale === "log";
  const position = logarithmic ? Math.round(100 * Math.log(value / p.min) / Math.log(p.max / p.min)) : value;
  const read = (raw: number | readonly number[]) => {
    const n = typeof raw === "number" ? raw : raw[0];
    if (!logarithmic) return n;
    const stepped = p.min + p.step * Math.round((p.min * (p.max / p.min) ** (n / 100) - p.min) / p.step);
    return n === 100 ? p.max : Math.min(p.max, Math.max(p.min, stepped));
  };
  const ends = p.ends?.[language.interfaceLanguage().startsWith("zh") ? "zh" : "en"];
  const label = p.name || p.variable;
  return <div className="effect-control">
    <div><strong>{label}</strong><output>{logarithmic ? position + "%" :
      p.bind === "duration" ? value.toFixed(2) + " s" : Number(value.toFixed(3))}</output></div>
    <Slider aria-label={label} thumbAlignment="center" disabled={disabled} value={[position]}
      min={logarithmic ? 0 : p.min} max={logarithmic ? 100 : p.max} step={logarithmic ? 1 : p.step}
      onValueChange={v => onChange(read(v))} onValueCommitted={v => onCommit?.(read(v))}/>
    {ends && <div className="effect-scale"><span>{ends[0]}</span><span>{ends[1]}</span></div>}
  </div>;
}
