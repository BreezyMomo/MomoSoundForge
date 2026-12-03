import { foleyLimits } from "./foleyParameters";
import { t } from "./i18n";
import { layerValue, type LayerField, type LayerValue, type PlayerInput } from "./model";
import { Range } from "./Range";
import { rodSwingLimits } from "./rodSwing";
import { isWaterScene } from "./waterParameters";

export const rodSwingControls = [
  ["rodSwing.diameterMm", "pro.param.rodSwing.diameterMm", ...rodSwingLimits.diameterMm, 1, "mm"],
  ["rodSwing.speedMps", "pro.param.rodSwing.speedMps", ...rodSwingLimits.speedMps, 1, "m/s"],
] as const;

type Props = {
  layer: PlayerInput;
  onChange: (key: LayerField, value: LayerValue, controlKey?: string) => void;
};

export function WaterAndFoleyControls({ layer, onChange }: Props) {
  const { type, water, foley } = layer.player;
  if (water && isWaterScene(type)) return <>
    <Range label={t("water.radius")} value={water.radiusMm} min={1} max={6} step={0.1} unit="mm" exactValue
      onChange={radiusMm => onChange("water", { ...water, radiusMm }, "radiusMm")} />
    {type === "waterBubbles" && <Range label={t("water.density")} value={water.density} min={2} max={18}
      step={1} unit={t("water.perSecond")} exactValue
      onChange={density => onChange("water", { ...water, density }, "density")} />}
  </>;
  if (!foley) return null;
  if ("overhangMm" in foley) return <>
    <Range label={t("foley.overhang")} value={foley.overhangMm} min={foleyLimits.overhangMm[0]}
      max={foleyLimits.overhangMm[1]} step={1} unit="mm" exactValue
      onChange={overhangMm => onChange("foley", { ...foley, overhangMm }, "overhangMm")} />
    <Range label={t("foley.deflection")} value={foley.deflectionMm} min={foleyLimits.deflectionMm[0]}
      max={foleyLimits.deflectionMm[1]} step={0.5} unit="mm" exactValue
      onChange={deflectionMm => onChange("foley", { ...foley, deflectionMm }, "deflectionMm")} />
  </>;
  return <>
    <Range label={t("foley.speed")} value={foley.speed} min={foleyLimits.speed[0]} max={foleyLimits.speed[1]}
      step={0.05} unit="×" exactValue onChange={speed => onChange("foley", { ...foley, speed }, "speed")} />
    <Range label={t("foley.pressure")} value={foley.pressure} min={foleyLimits.pressure[0]} max={foleyLimits.pressure[1]}
      step={1} unit="%" exactValue onChange={pressure => onChange("foley", { ...foley, pressure }, "pressure")} />
  </>;
}

export function RodSwingControls({ layer, onChange }: Props) {
  return rodSwingControls.map(([key, label, min, max, step, unit]) =>
    <Range key={key} label={t(label)} value={layerValue(layer, key) as number} min={min} max={max}
      step={step} unit={unit} exactValue onChange={v => onChange(key, v)} />);
}
