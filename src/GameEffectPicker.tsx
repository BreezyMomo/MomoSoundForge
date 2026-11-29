import { useRef, useState } from "react";
import { Button, Dialog, DialogContent, DialogTitle, Slider } from "@momo/workbench/react";
import { Play, Volume2 } from "lucide-react";
import { gameEffects, effectChoices, gameEffectProject } from "./gameEffects";
import type { GameEffect } from "./supercollider/program";
import type { Project } from "./model";
import { t } from "./i18n";

export function EffectControl({voice, value, onChange, onCommit, disabled}: {
  voice: GameEffect; value: number; disabled?: boolean;
  onChange: (value: number) => void; onCommit?: (value: number) => void;
}) {
  const {min, max, field} = gameEffects[voice];
  const seconds = field === "generatorDuration";
  // Show perceptual controls in plain percentages; the engine stores actual Hz and seconds.
  const amount = seconds ? value : Math.round(100 * Math.log(value/min) / Math.log(max/min));
  const convert = (x: number) => seconds ? Number(x.toFixed(2)) : Math.round(min * (max/min)**(x/100));
  const label = t("sfx.control." + voice);
  return <div className="effect-control">
    <div><strong>{label}</strong><output>{seconds ? value.toFixed(2) + " s" : amount + "%"}</output></div>
    <Slider aria-label={label} value={[amount]} min={seconds ? min : 0} max={seconds ? max : 100}
      thumbAlignment="center" step={seconds ? 0.01 : 1} disabled={disabled}
      onValueChange={x=>onChange(convert(Array.isArray(x) ? x[0] : x))}
      onValueCommitted={x=>onCommit?.(convert(Array.isArray(x) ? x[0] : x))} />
    <div className="effect-scale"><span>{t("sfx.low."+voice)}</span><span>{t("sfx.high."+voice)}</span></div>
  </div>;
}

export function GameEffectPicker({effect, onClose, onPreview, onInsert, canInsert, playback}: {
  effect?: GameEffect;
  onClose: () => void; onPreview: (project: Project, key: string) => void;
  onInsert: (project: Project) => void; canInsert: boolean; playback: string | null;
}) {
  const [voice, setVoice] = useState<GameEffect>(effect ?? "uiConfirm");
  const [values, setValues] = useState<Partial<Record<GameEffect, number>>>({});
  const sequence = useRef(0);
  const value = values[voice] ?? gameEffects[voice].initial;
  const make = (choice: GameEffect, v: number) => gameEffectProject(choice, v, t("sfx."+choice));
  function listen(choice: GameEffect, v: number) {
    onPreview(make(choice, v), "sfx-preview-" + choice + "-" + ++sequence.current);
  }
  return <Dialog open onOpenChange={open=>{if (!open) onClose();}}>
    <DialogContent className="game-effect-dialog">
      <DialogTitle>{effect ? t("sfx.adjustNamed", t("sfx."+effect)) : t("add.gameEffects")}</DialogTitle>
      <div className={effect ? "single-effect-layout" : "effect-layout"}>
        {!effect && <div className="effect-choices">{effectChoices.map(choice=>{
          const active = playback?.startsWith("sfx-preview-"+choice+"-");
          const Icon = active ? Volume2 : Play;
          return <Button key={choice} variant={voice===choice ? "secondary" : "ghost"} aria-pressed={voice===choice}
            aria-label={t("sfx.listen", t("sfx."+choice))} onClick={()=>{
              setVoice(choice); listen(choice, values[choice] ?? gameEffects[choice].initial);
            }}><Icon size={15} aria-hidden="true"/>{t("sfx."+choice)}</Button>;
        })}</div>}
        <section className="effect-detail" aria-label={t("sfx."+voice)}>
          {!effect && <><small>{t("sfx.category."+gameEffects[voice].category)}</small><h3>{t("sfx."+voice)}</h3></>}
          <EffectControl voice={voice} value={value}
            onChange={v=>setValues(prev=>({...prev,[voice]:v}))} onCommit={v=>listen(voice,v)}/>
          <div className="button-group">
            <Button variant="outline" onClick={()=>listen(voice,value)}><Play size={14}/>{t("resources.listen")}</Button>
            <Button disabled={!canInsert} onClick={()=>onInsert(make(voice,value))}>{t("sfx.insert")}</Button>
          </div>
        </section>
      </div>
    </DialogContent>
  </Dialog>;
}
