# 编排和交付

用户已有作品时，先找出要保留的乐器、编排、时长和循环区。下面的 120 BPM 和 35 秒只用于示范。

## 挑选正确的操作

| 目标 | 编辑器 | MCP 或离线工具 |
| --- | --- | --- |
| 查当前可用乐器 | 声音资源库中按乐器筛选 | MCP 用 `sound_resources` 的 `kind:"instrument"`。CLI 的 `catalog` 默认只查随附库。 |
| 移动或复制几小节 | 「乐句」按 1、2 或 4 小节分段，可跨轨选择。移动保持各自轨道和间距。 | 用当前完整乐谱改写受影响的音符。`op:"move"` 调整声音树的父组和顺序，不能用它移动时间。 |
| 整首改速 | 「作品速度」会同步音乐片段和相关时长。 | `project.patch` 不接受 `bpm`。单改 `player.score.bpm` 只换该谱的拍速。需要编辑器整首联动时使用界面。 |
| 自动化轨整体变轻 | 「曲线」中选「调低 10%」并应用。 | 同比例缩放 `automation.gain` 各点，并保留声像、低通及其他字段。 |
| 一次导出两个版本 | 「导出两版（ZIP）」 | MCP 分两次 `sound_export`。离线 `render` 只渲染原生 WAV。 |

## 按乐句改音符

1. 在连接页面用 `sound_capture`，离线用 `node scripts/cli.mjs inspect --input work.soundforge`。读取目标节点的 `path` 和 `id`、`player.score`、`start`、`sourceStart`、`sourceEnd`、`speed` 和 `duration`。检查父组、循环、倒放、裁剪、静音、独奏和组合控件。界面上的乐句是按时间投影的音符集合，工程没有可直接写入的乐句块数组。
2. 四拍小节的时长为 `240 / 作品 BPM` 秒。对与根时间轴对齐、正向、无循环的普通片段，源音符的全曲时间为 `start + (音符.start × 60 / score.bpm − sourceStart) / speed`。嵌套、反向、重复或有变速父组时，先核实变换及可听区间，优先让编辑器处理支持的移动。不要把剪掉的音符一起挪动。
3. 例如 120 BPM 下，复制第 5–6 小节到第 9–10 小节，起点从 8 秒移到 16 秒。同速、同 BPM 的普通轨道上，每个音的 `start` 增加 16 拍。对不同速度的轨道，按同一个秒差分别换算源拍差。保留每轨内部间距、时值、力度、奏法和乐器引用。复制分配新音符 ID，移动保留原 ID。避开未选中的音符和跨界延音，发生冲突时整组换位置。
4. 局部改写优先用 `phrase`，可复用 `sound_capture` 返回的 `phraseSelection`。在源谱面的 `fromBeat` 到 `toBeat` 内列出完整替换音符，保留的音只写原 `id` 和变化的字段。跨界延音不参与替换。循环轨仅在用户要改所有轮时传 `allPasses:true`。多轨修改放在同一批操作，每谱面最多 256 个音，整个工程最多 1024 个。若需改动片段本身，再用 `patch` 保留完整 `player.score`，检查时长、读取范围和裁剪边界。
5. 重新检查 `instrumentIssues`。在连接页面上用 `sound_render` 的 `node` 单听指定层，再省略 `node` 按整曲时间选 `start` 和 `end` 听上下文。单层时间与整曲位置可能不同。替换乐器前可在界面用「单听此轨」和「放入全曲」比较同一乐句。

## 保留音量起伏

有增益曲线时，仅改基础 `gain` 不能调整现有曲线。读出完整 `automation`，只改 `gain` 点的 `value`，保留每个 `time`。例如调低 10% 时，0、1、0.6 变成 0、0.9、0.54。若最高点为 `peak > 0`，上调时统一采用 `min(目标倍数, 1.5 / peak)`，避免逐点截顶改变曲线。全零曲线不能靠等比放大恢复。若参数由组合控件驱动，先核对绑定，避免覆盖。监听音量仅影响本机试听。

## 交付一圈和带结尾的整首

单圈秒数为 `end − start − crossfade`。先写好衔接处，再为独立结尾留出时间。以从零开始、16 小节、120 BPM 的作品为例，单圈 32 秒，交叉淡化 0.25 秒，循环选区需到 32.25 秒。有前奏时保留原循环起点，结束时间等于该起点加上 32.25 秒，检查整首仍容得下结尾。已有边界正确时跳过这一步。下例只适用于从零开始的循环。

```json
{"op":"project","patch":{"duration":35,"loopRegion":{"start":0,"end":32.25,"crossfade":0.25}}}
```

设置区域不会自动写结尾。用编辑器的「试听接缝」检查衔接，在导出窗口用「循环试听成品」听实际循环。检查整首最后一个按住音及释放是否被截断。原生试听的两个切片无法复现交叉淡化后的接缝。

- **界面**　有循环区域时，播放栏和导出窗口同步选择版本。单个文件使用 `_loop` 或 `_full`。双版 ZIP 只装两份音频，另存 `.soundforge` 供编辑。没有区域时只提供普通播放循环开关，单版文件名使用 `_01`。
- **MCP**　先核对 `sound_schema.currentExportSettings`。用相同的 `pageId` 和有效的 `snapshotId`，分别传以下两组 `sound_export` 参数。前缀要不同，单次下载仍会追加 `_01`。示例只导出音频，若需要工程，在其中一次将 `includeProject` 改为 `true`。先确认两份来自同一工程版本。
- **CLI**　`render` 忽略界面选择，输出原生整曲 WAV。需要交叉淡化后的循环文件时，用编辑器打开工程并导出，或使用连接页面的 MCP。不要把原生整曲改名成循环版。

```json
{"settings":{"format":"wav","prefix":"village_loop","loopOnly":true},"includeProject":false}
```

```json
{"settings":{"format":"wav","prefix":"village_full","loopOnly":false,"preserveTail":false,"trimSilence":false,"tail":0},"includeProject":false}
```

示例中的整首按 35 秒作品窗口交付。若需要自然尾音且允许文件更长，再选择 `preserveTail:true`。循环版会忽略保留尾音、裁静音和末尾追加静音。`variantSetId` 用于不同变体，与双版 ZIP 无关。详见[实时导出](live-editor.md#export)和[离线流程](offline.md)。
