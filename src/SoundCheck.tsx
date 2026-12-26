import { useEffect, useMemo, useState } from "react";
import { Button, Dialog, DialogContent, DialogTitle } from "@momo/workbench/react";
import { ChartNoAxesColumn, Play, Square } from "lucide-react";
import { t } from "./i18n";
import type { Project, RenderResult } from "./model";
import { analyzeAudio, bandEdges, compareAudio, matchedPair } from "./audioAnalysis";
import { makeLoop, seamPreview } from "./exportAudio";
import { auditionExcerpt } from "./editAudition";
import "./soundCheck.css";

type Props = {
  project: Project;
  result: RenderResult | null;
  previous?: Project;
  playing: string | null;
  render: (p:Project, signal:AbortSignal)=>Promise<RenderResult>;
  play: (r:RenderResult,id:string)=>void;
  stop: ()=>void;
};

export function SoundCheck(props: Props) {
  const [open,setOpen] = useState(false);
  return <>
    <Button variant="outline" aria-label={t("review.title")} title={t("review.title")}
      disabled={!props.result} onClick={()=>{props.stop(); setOpen(true);}}>
      <ChartNoAxesColumn size={15} aria-hidden="true"/><span>{t("review.title")}</span>
    </Button>
    <Dialog open={open} onOpenChange={v=>{ if (!v) props.stop(); setOpen(v); }}>
      <DialogContent className="sound-check">
        <DialogTitle>{t("review.title")}</DialogTitle>
        {open && (props.result ? <Report {...props} result={props.result}/> : <p role="status">{t("editor.rendering")}</p>)}
      </DialogContent>
    </Dialog>
  </>;
}

function Report({project,result,previous,render,play,stop,playing}: Props & {result:RenderResult}) {
  const [match,setMatch] = useState(true);
  const [before,setBefore] = useState<{project:Project; audio?:RenderResult}>();
  useEffect(()=>{
    if (!previous) return;
    const abort = new AbortController();
    render(previous,abort.signal).then(audio=>{
      if (!abort.signal.aborted) setBefore({project:previous,audio});
    }).catch(()=>{ if (!abort.signal.aborted) setBefore({project:previous}); });
    return ()=>abort.abort();
  },[previous,render]);
  const a = previous && before?.project===previous ? before.audio : undefined;
  const check = useMemo(()=>analyzeAudio(result,project),[result,project]);
  const changes = useMemo(()=>a && compareAudio(analyzeAudio(a),check),[a,check]);
  const [first,second] = useMemo(()=>a && match ? matchedPair(a,result) : [a,result],[a,result,match]);
  const listen = (key:string,label:string,getAudio:()=>RenderResult) => {
    const id = "review-"+key, active = playing===id;
    const Icon = active ? Square : Play;
    return <Button size="sm" variant={active ? "secondary" : "outline"} aria-pressed={active}
      onClick={()=>active ? stop() : play(getAudio(),id)}><Icon size={14}/>{label}</Button>;
  };
  const around = (time:number, key:string)=>listen(key,t("review.around",(time/1000).toFixed(2)),()=>
    auditionExcerpt(result,{start:Math.max(0,time/1000-0.35),end:Math.min(time/1000+0.8,result.left.length/result.sampleRate)}));
  const band = (i:number)=>bandEdges[i]+"–"+bandEdges[i+1];
  const name = (id:string)=>project.inputs.find(l=>l.id===id)?.name ?? id;
  return <div className="check-body">
    <p>{t("review.scope")}</p>
    <div className="check-play">
      {first && listen("before",t("review.previous"),()=>first)}
      {listen("current",t(first?"review.current":"review.listen"),()=>second)}
      {project.loopRegion && listen("seam",t("review.checkSeam"),()=>seamPreview(makeLoop(result,project.loopRegion!)))}
      {a && <label><input type="checkbox" checked={match} onChange={e=>{stop(); setMatch(e.target.checked);}}/> {t("review.match")}</label>}
    </div>
    {previous && !a && <p role="status">{t(before?.project===previous?"review.unavailable":"review.comparing")}</p>}
    {changes && <p>{t("review.diff",changes.rmsChangeDb,changes.durationChangeMs,Math.round(changes.spectralDistance*100))}</p>}
    <div className="check-levels">
      <div>{t("review.peak")}<strong>{check.peakDb} dBFS</strong></div>
      <div>RMS<strong>{check.rmsDb} dBFS</strong></div>
      {(["onset","attack","decay","tail"] as const).map(k=>{
        const value = check[`${k}Ms`];
        return <div key={k}>{t("review."+k)}<strong>{value===null ? "—" : value+" ms"}</strong></div>;
      })}
      <div>{t("review.silence")}<strong>{check.trailingSilenceMs} ms</strong></div>
    </div>
    <p>{t("review.shape")}</p>
    <h3>{t("review.spectrum")}</h3>
    {check.bandPower.map((power,i)=><div className="check-band" key={i}>
      <span>{band(i)} Hz</span><div><div style={{width:power*100+"%"}}/></div><span>{(power*100).toFixed(1)}%</span>
    </div>)}
    {!!check.leadingHz.length && <p>{t("review.hz",check.leadingHz.join(" / "))}</p>}
    <h3>{t("review.checks")}</h3>
    {!check.issues.length && !check.masking.length && <p>{t("review.clear")}</p>}
    {check.issues.map(issue=><div className="check-hint" key={issue}>
      <span>{t("review."+issue,issue==="jump" ? (check.jumpMs/1000).toFixed(3) : check.sourcePeakDb)}</span>
      {issue==="jump" && around(check.jumpMs,"jump")}
      {issue==="cut" && around(check.durationMs,"cut")}
    </div>)}
    {check.masking.map(({ids,band:b,atMs},i)=><div className="check-hint" key={i}>
      <span>{t("review.mask",name(ids[0]),name(ids[1]),band(b))}</span>{around(atMs,"mask"+i)}
    </div>)}
  </div>;
}
