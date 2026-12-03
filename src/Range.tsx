import { useId } from "react";
import { Field, FieldLabel, WorkbenchNumberInput, WorkbenchSlider } from "@momo/workbench/react";
import { SynthParameterEnds } from "./SynthParameterSlider";
import type { SynthParameter } from "./synthesizers";
import { t } from "./i18n";

export function Range({
  label,
  value,
  min,
  max,
  step = 0.01,
  unit = "",
  onChange,
  disabled = false,
  unbounded = false,
  exactValue = false,
  ends,
}: {
  ends?: SynthParameter["ends"];
  exactValue?: boolean;
  unbounded?: boolean;
  disabled?: boolean;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  const id = useId();
  const precision = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
  return (
    <Field className="wb:gap-1">
      <div className="wb:flex wb:items-center wb:justify-between wb:gap-2">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <div className="wb:flex wb:items-center wb:gap-1">
          <WorkbenchNumberInput
            id={id}
            label={label}
            value={exactValue ? value : Number(value.toFixed(precision))}
            min={min}
            max={unbounded ? undefined : max}
            step={step}
            disabled={disabled}
            onValueCommit={onChange}
            className="sound-range-number"
          />
          {unit && <span>{unit}</span>}
        </div>
      </div>
      <WorkbenchSlider
        label={t("control.slider", label)}
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onValueChange={onChange}
      />
      <SynthParameterEnds ends={ends}/>
    </Field>
  );
}
