// Match the action and its object in either order, across all libraries.
const open = ["打开","开","开启","关","open","opening","unlock","close"];
const actions = [
  { zh:"开门", en:"open door", terms:["开门","门锁","门开","wooden door","lock release","door opening"], objects:["门","door"], verbs:open },
  { zh:"宝箱", en:"treasure chest", terms:["宝箱","宝匣","treasure chest","loot chest"], objects:["宝箱","箱子","chest"], verbs:open },
  { zh:"走路", en:"walk", terms:["走路","行走","脚步","步行","walk","walking","footstep","footsteps"] },
  { zh:"按钮", en:"button", terms:["按钮","点击","按键","界面确认","button","click","ui confirm"] },
  { zh:"硬币", en:"coin", terms:["硬币","金币","钱币","coin","coins","coin pickup"], objects:["钱","货币","金币","硬币","coin","coins","money"], verbs:["捡","拾","收集","收取","获取","获得","拿","捞","pick","collect","grab"] },
  { zh:"挥剑", en:"sword swing", terms:["挥剑","挥刀","挥动","剑挥","sword swing","sword slash","fast swing","whoosh"], objects:["剑","刀","sword"], verbs:["挥","swing","slash"] },
];
const normalize = (s:string) => s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
function contains(text:string, term:string) {
  if (!/^[a-z ]+$/.test(term)) return text.includes(term);
  return (" "+text.replace(/[^a-z]+/g," ")+" ").includes(" "+term+" ");
}
function relatedActions(query:string) {
  return actions.filter(a => a.terms.some(t => contains(query,t)) ||
    (a.objects?.some(o => contains(query,o)) && a.verbs?.some(v => contains(query,v))));
}
export function resourceSearch(query:string) {
  const q = normalize(query);
  const aliases = relatedActions(q).flatMap(action => action.terms);
  return (names:string[], detail:string) => {
    if (!q) return 1;
    const titles = names.map(normalize);
    if (titles.includes(q)) return 5;
    if (titles.some(title => title.includes(q))) return 4;
    if (titles.some(title => aliases.some(term => contains(title,term)))) return 3;
    return normalize(detail).includes(q) ? 2 : 0;
  };
}
export function suggestedSearches(query:string, english:boolean) {
  const q = normalize(query);
  const related = relatedActions(q);
  return actions.filter(a => related.includes(a) ||
    a.objects?.some(o => contains(q,o))).map(a => english ? a.en : a.zh);
}
