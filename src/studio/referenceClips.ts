import { t } from "../i18n";

export const MAP_ORIGIN = "https://www.ocf.berkeley.edu/~acowen/music.html";
export const MAP_PAPER = "https://doi.org/10.1073/pnas.1910704117";
const configuredBase = import.meta.env.VITE_EMOTION_MAP_BASE?.trim();
export const mapBase = configuredBase
  ? configuredBase.replace(/\/+$/, "") + "/"
  : "./emotion-map/cowen-2020-v1/";
export type View = "all" | "usa" | "china";
export type MapPoint = { x: number; y: number; color: string; letter: string };
export type ReferenceClip = {
  id: number;
  source: string | null;
  ratings: Record<string, number>;
  affect: (number | null)[];
  views: Record<View, MapPoint>;
};
export const affectAxes = [
  "arousal",
  "attention",
  "certainty",
  "commitment",
  "dominance",
  "enjoyment",
  "identity",
  "obstruction",
  "safety",
  "valence",
  "familiarity",
] as const;

// Original listener labels also serve as the stable vocabulary used by the composition skill.
export const feelings = [
  ["Amusing", "amusing", "滑稽 搞笑 逗趣 俏皮 诙谐 funny playful whimsical"],
  ["Annoying", "annoying", "烦人 恼人 厌烦 irritating"],
  ["Anxious, tense", "tense", "紧张 紧迫 紧绷 压迫 焦虑 不安 追赶 追逐 悬疑 危机 危险 suspense suspenseful tense tension anxious urgent chase danger"],
  ["Beautiful", "beautiful", "优美 美丽 唯美 beautiful"],
  [
    "Calm, relaxing, serene",
    "calm",
    "平静 安宁 安静 安心 安全 放松 轻松 舒缓 舒适 治愈 宁静 平和 温馨 温暖 松口气 松一口气 夜归 calm peaceful quiet relaxing relaxed serene cozy cosy soothing relief relieved safe",
  ],
  ["Dreamy", "dreamy", "梦幻 梦境 空灵 仙境 缥缈 奇幻 dreamy dreamlike ethereal magical"],
  [
    "Energizing, pump-up",
    "energy",
    "振奋 热血 活力 激昂 激烈 战斗 燃起来 动感 energizing energetic energized pumped intense battle combat",
  ],
  ["Erotic, desirous", "desire", "欲望 情欲 sensual desire"],
  ["Indignant, defiant", "defiant", "不屈 反抗 愤慨 defiant indignant"],
  [
    "Joyful, cheerful",
    "joy",
    "欢乐 开心 愉快 高兴 欢呼 快乐 欢快 轻快 喜悦 愉悦 明快 轻盈 cheerful happy joyful joyous upbeat bouncy lively lighthearted",
  ],
  ["Sad, depressing", "sad", "忧伤 悲伤 难过 哀伤 沮丧 感伤 伤感 悲凉 凄凉 失落 孤独 sad sorrowful wistful melancholy melancholic lonely"],
  ["Scary, fearful", "fear", "吓人 恐惧 恐怖 害怕 惊悚 恐慌 阴森 可怕 scary fearful horror creepy spooky frightening"],
  [
    "Triumphant, heroic",
    "victory",
    "胜利 凯旋 英雄 战胜 通关 triumphant victory heroic win triumph glorious",
  ],
  ["Angry", "angry", "生气 愤怒 angry furious"],
  ["Awe-inspiring, amazing", "awe", "敬畏 壮丽 震撼 宏伟 awe majestic"],
  ["Bittersweet", "bittersweet", "苦乐交织 苦甜 百感交集 bittersweet"],
  [
    "Compassionate, sympathetic",
    "compassion",
    "同情 怜悯 悲悯 compassionate sympathetic",
  ],
  [
    "Eerie, mysterious",
    "mystery",
    "神秘 诡异 遗迹 好奇 探索 未知 mysterious mystery eerie curious explore exploration",
  ],
  ["Entrancing", "entrancing", "着迷 入迷 hypnotic entrancing"],
  ["Euphoric, ecstatic", "euphoria", "狂喜 欣喜若狂 euphoric ecstatic"],
  ["Exciting", "exciting", "刺激 兴奋 exciting thrilled"],
  ["Goose bumps", "chills", "起鸡皮疙瘩 战栗 chills goosebumps"],
  ["Nauseating, revolting", "disgust", "恶心 厌恶 nauseating revolting"],
  ["Painful", "pain", "痛苦 伤痛 painful grief"],
  ["Proud, strong", "pride", "自豪 骄傲 坚强 坚定 pride proud strong"],
  ["Romantic, loving", "romance", "浪漫 爱意 爱情 romantic loving"],
  [
    "Tender, longing",
    "longing",
    "想家 温柔 思念 怀念 眷恋 怀旧 不舍 告别 tender longing homesick nostalgic farewell",
  ],
  [
    "Transcendent, mystical",
    "mystical",
    "神圣 超然 玄妙 mystical transcendent",
  ],
] as const;
export const feelingName = (label: string) => {
  const item = feelings.find(([original]) => original === label);
  return item ? t("mood.label." + item[1]) : label;
};
// Scene nouns help when the player has not named a feeling. In “relief after
// battle” or “战斗结束后安心休息”, the intended feeling should come first.
const contextWords = new Set([
  "战斗", "通关", "追赶", "追逐", "遗迹", "探索", "未知", "夜归",
  "battle", "combat", "chase", "explore", "exploration",
]);
export function sceneFeelings(scene: string) {
  const text = scene.toLowerCase();
  const found: { label: string; at: number; excluded: boolean; context: boolean }[] = [];
  for (const [label, , words] of feelings) {
    for (const word of words.split(" ")) {
      const regex = new RegExp(
        /^[a-z]+$/.test(word) ? "\\b" + word + "\\b" : word,
        "gu",
      );
      for (const match of text.matchAll(regex)) {
        const at = match.index!;
        const prefix = text.slice(Math.max(0, at - 32), at);
        const excluded =
          /(?:不要|避免|不想要?|不希望|别|没有|不带|不|\b(?:not|without|avoid|no)\b)\s*(?:让(?:玩家|人)?(?:觉得|感到)?|感到)?\s*(?:太|过于|那么|很|有|too\s+|very\s+)?\s*$/i.test(
            prefix,
          );
        found.push({ label, at, excluded, context: contextWords.has(word) });
      }
    }
  }
  found.sort((a, b) => Number(a.context) - Number(b.context) || a.at - b.at);
  const excluded = new Set(found.filter((x) => x.excluded).map((x) => x.label));
  const wanted = [
    ...new Set(found.filter((x) => !excluded.has(x.label)).map((x) => x.label)),
  ];
  return { wanted, excluded };
}
export function recommend(
  tracks: ReferenceClip[],
  labels: string[],
  excluded: Set<string>,
  offset: number,
) {
  const used = new Set<string>();
  return labels.flatMap((label) => {
    const score = (r: ReferenceClip) =>
      (r.ratings[label] ?? 0) -
      Math.max(0, ...Array.from(excluded, (key) => r.ratings[key] ?? 0));
    const ranked = tracks
      .filter((r) => score(r) > 0)
      .sort((a, b) => score(b) - score(a) || a.id - b.id);
    const picks: { track: ReferenceClip; label: string }[] = [];
    const count = labels.length === 1 ? 3 : 1;
    for (let i = 0; i < ranked.length && picks.length < count; i++) {
      const track = ranked[(offset * count + i) % ranked.length];
      const source = track.source || String(track.id);
      if (used.has(source)) continue;
      used.add(source);
      picks.push({ track, label });
    }
    return picks;
  });
}
export const clipAudio = (id: number) =>
  mapBase + "audio/" + String(id).padStart(4, "0") + ".mp3";
export const topFeelings = (clip: ReferenceClip) =>
  Object.entries(clip.ratings)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

export function similarClips(
  tracks: ReferenceClip[],
  target: ReferenceClip,
  offset: number,
) {
  const used = new Set([target.source || String(target.id)]);
  // For a fixed target its norm is constant. Rank by cosine similarity of listener profiles.
  const ranked = tracks
    .map((track) => {
      let dot = 0,
        power = 0;
      for (const [label, n] of Object.entries(track.ratings)) {
        dot += n * (target.ratings[label] ?? 0);
        power += n * n;
      }
      return { track, score: power > 0 ? dot / Math.sqrt(power) : 0 };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.track.id - b.track.id);
  const distinct = ranked.filter(({ track }) => {
    const key = track.source || String(track.id);
    if (used.has(key)) return false;
    used.add(key);
    return true;
  });
  const start = (offset * 3) % Math.max(1, distinct.length);
  return distinct
    .slice(start, start + 3)
    .map(({ track }) => ({ track, label: topFeelings(track)[0][0] }));
}

export async function loadMap(signal: AbortSignal): Promise<ReferenceClip[]> {
  const res = await fetch(mapBase + "index.json", { signal });
  if (
    !res.ok ||
    !res.body ||
    Number(res.headers.get("content-length")) > 3_000_000
  )
    throw Error("mood.unavailable");
  const reader = res.body.getReader(),
    decoder = new TextDecoder();
  let bytes = 0,
    text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((bytes += value.byteLength) > 3_000_000) {
      await reader.cancel();
      throw Error("mood.unavailable");
    }
    text += decoder.decode(value, { stream: true });
  }
  const parsed = JSON.parse(text + decoder.decode());
  if (
    parsed?.schema !== "momo.emotion-map/v1" ||
    !Array.isArray(parsed.tracks) ||
    !parsed.tracks.length ||
    parsed.tracks.length > 5000
  )
    throw Error("mood.unavailable");
  const ids = new Set<number>();
  const labels = new Set<string>(feelings.map(([label]) => label));
  for (const r of parsed.tracks) {
    if (
      !r ||
      !Number.isSafeInteger(r.id) ||
      r.id < 1 ||
      r.id > 9999 ||
      ids.has(r.id) ||
      !r.ratings ||
      !Object.keys(r.ratings).length ||
      !Array.isArray(r.affect) ||
      r.affect.length !== affectAxes.length ||
      !r.affect.every(
        (n: unknown) =>
          n === null ||
          (typeof n === "number" && Number.isFinite(n) && n >= 1 && n <= 9),
      ) ||
      !Object.entries(r.ratings).every(
        ([k, v]) =>
          labels.has(k) &&
          typeof v === "number" &&
          Number.isInteger(v) &&
          v >= 0 &&
          v <= 100,
      ) ||
      !(
        r.source === null ||
        (typeof r.source === "string" &&
          /^https?:\/\//i.test(r.source) &&
          r.source.length <= 4096)
      ) ||
      !["all", "usa", "china"].every((view) => {
        const p = r.views?.[view];
        return (
          p &&
          Number.isFinite(p.x) &&
          p.x >= 0 &&
          p.x <= 1200 &&
          Number.isFinite(p.y) &&
          p.y >= 0 &&
          p.y <= 800 &&
          /^[A-M]$/.test(p.letter) &&
          /^#[0-9a-f]{6}$/i.test(p.color)
        );
      })
    )
      throw Error("mood.unavailable");
    ids.add(r.id);
  }
  return parsed.tracks;
}
