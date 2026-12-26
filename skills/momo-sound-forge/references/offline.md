# 离线原生工具

进入解压后的 `momo-sound-forge/` 目录，确认同级有 `SKILL.md`、`scripts/` 和 `assets/`。需要 Node.js 22+，无需 npm install。脚本在打包时生成。若只有应用源码，在仓库根目录运行 `npm run ai:build` 后解压 `public/ai/momo-sound-forge.zip`。输出文件必须不存在，重新运行时换一组文件名。

## 从音效目录到可编辑工程

```sh
node scripts/cli.mjs help
node scripts/cli.mjs schema
node scripts/cli.mjs catalog --query 捡钱
node scripts/cli.mjs fetch-sound --id bundled:sc-coin-pickup --out pickup.soundforge
node scripts/cli.mjs validate --input pickup.soundforge
node scripts/cli.mjs render --input pickup.soundforge --out pickup.wav
```

`catalog` 的 `sounds` 列出可读取的资源。把实际返回的 ID 传给 `fetch-sound`，即可得到带声音层的工程。有了编辑方案后，把符合 `schema` 的操作数组保存为 `edits.json`，再运行 `node scripts/cli.mjs edit --input pickup.soundforge --operations edits.json --out pickup-v2.soundforge`。`render` 输出原生 WAV、峰值和 RMS。多格式成品可用下方 `export` 或网页导出。

## 检查与批量交付

从模板创建分层作品可用 `new --recipe step`，还可选 `sword`、`spell`、`blast`、`reward`。默认中文，加 `--language en` 使用英文名称。用 `inspect` 查看四个组合控件的 ID，通过 `project.patch.controlValues` 修改，保留需要继续使用的其他值。

```sh
node scripts/cli.mjs new --recipe step --out step.soundforge
node scripts/cli.mjs inspect-node --input step.soundforge --node assets/heel.json
node scripts/cli.mjs analyze --input step.soundforge
node scripts/cli.mjs export --input step.soundforge --settings assets/mono.json --out step.wav
node scripts/cli.mjs batch --input step.soundforge --plan assets/steps.json --out steps.zip
```

`--node` 指向含 `path` 与 `id` 的 JSON 文件。按节点分析时也可传给 `analyze`。峰值与 RMS 使用 dBFS，最低显示值为 −120。起音与尾音按整段最高峰估计，频带功率和主要频率采用分窗估算。遮盖提示只比较同时发声的顶层声轨。检测到突变、截断或频率重叠时，复听再判断。分析不修改工程。

`export` 与网页共用预处理、格式和编码参数。可选 `--settings` 使用 `schema.export` 中的字段，省略时采用默认值。WAV、OGG、MP3 或 FLAC 后缀须与格式一致。仅导出循环时设置 `loopOnly:true`，工程须有循环区域。

`batch` 要求 `schema` 为 `momo.soundforge.batch/v1`。传 `variants` 生成 1–5 个确定性变体，或传 `takes` 从相同原件分别执行 1–5 组编辑。以下方案保留默认工程文件，按编号输出两份 WAV 与分析清单。

```json
{"schema":"momo.soundforge.batch/v1","takes":[
  {"name":"Light","operations":[{"op":"project","patch":{"controlValues":{"recipe-weight":20}}}]},
  {"name":"Heavy","operations":[{"op":"project","patch":{"controlValues":{"recipe-weight":85}}}]}
]}
```

设置 `includeProject:false` 可省略工程。有循环区时 `bothRanges:true` 同时交付循环和整段。每批文件内容合计最多 128 MiB，单个候选超出预算或校验失败会取消整包。清单中的分析与差异针对原生渲染，成品参数按各输出编码前的音频计算。

## 修改已有工程

1. 运行 `node scripts/cli.mjs inspect --input pickup.soundforge`。标准输出为 JSON，包含 `project` 与 `instrumentIssues`。从 `project.inputs` 读节点 ID、时长和自动化，从 `player.score` 读乐器和音符。进入 `player.mix.inputs` 时把父输入 ID 依次加入 `path`，根路径为 `[]`。先核对名称、路径和原值，同名轨不能仅凭名称选择。
2. 快照只含样本元数据，缺少 PCM。保留原始工程包作为 `edit --input`，不要把 inspect 输出当成可回写的工程或 `insert.project`。大型作品只提取相关字段到对话中。已有工程涉及的用户命名、来源与编排也可能是私人信息。
3. 例如将一条自动化轨调轻 10%，从 inspect 输出复制该轨完整 `automation`，仅将 `gain` 各点的 `value` 乘 0.9，保留各点时间与其他参数。用该轨实际 `path` 和 `id` 写入一条 `patch` 操作，用数组包住后保存成 UTF-8 JSON。
4. 运行 `edit` 到新文件，再 `inspect` 和 `validate` 核对新旧工程，比较轨道、循环区和覆盖问题，最后 `render` 试听。若旧版工具的 `help` 没有 inspect，更新安装包或改用已连接页面读取。

## 用操作数组创建两音确认声

[confirmation.json](../assets/confirmation.json) 把 C5 和 G5 分成两层，第二声晚 0.12 秒进入，整段 0.5 秒。它会设置根作品时长，示例从空白开始。

```sh
node scripts/cli.mjs new --name Confirm --out blank.soundforge
node scripts/cli.mjs edit --input blank.soundforge --operations assets/confirmation.json --out confirm.soundforge
node scripts/cli.mjs validate --input confirm.soundforge
node scripts/cli.mjs render --input confirm.soundforge --out confirm.wav
```

`--operations` 文件的顶层是数组，直接写 `op` 对象。不要套 MCP 的 pageId、snapshotId 或 operations 外壳。一次最多 64 个操作。创作参数使用 `layer.player`。CLI 的 `insert` 需要完整的 `project` 对象，不能只传 `soundId`。要从目录起步用 `fetch-sound`。若需在已有工程里按目录 ID 插入乐器，优先使用[连接页面的流程](live-editor.md)。

`validate` 的 valid 表示工程校验通过，仍要看 `instrumentIssues`。检查 `render` 的 duration、peak、rms、tailLimited 等输出。它不会自动截取循环区或生成双版 ZIP。详见[编排和交付](arrangement.md)。

## 乐器与采样依赖

随附目录可离线检索。试听乐器时先取资源，再让引擎生成临时试听乐句。录音乐器缺少本地依赖时，获取资源包需要联网。

```sh
node scripts/cli.mjs catalog --query 中音笛
node scripts/cli.mjs fetch-resource --id bundled:sc-minidizi-tenor2 --out dizi.sfresource
node scripts/cli.mjs resource-render --input dizi.sfresource --out dizi.wav
```

制作自己的乐谱时，用 `resource-project --input dizi.sfresource --out dizi.soundforge` 生成空谱，再写音符。查询外部音库时用 `catalog --url INDEX_URL --query TERM`，选中后用 `remote-fetch --url INDEX_URL --id ENTRY_ID --out sound.sfresource` 取得该库资源和完整依赖。两个命令都使用库的目录网址。

`.soundforge` 和 `.sfresource` 都是带依赖的 ZIP 包，用 CLI 打开。自写定义 JSON 可用 `resource-pack` 封存。

若随附目录与网页版本不同，重新下载网页的 Skill。CLI 可离线检索随附目录和读取用户提供的资源包。需要显式补取未内嵌录音时，按 CLI 提示传 `--site EDITOR_URL` 指定编辑器站点。它与外部目录的 `--url INDEX_URL` 用途不同。浏览器内的「我的版本」需通过已连接页面查询，或先从网页导出。

## 导入原始 WAV

支持单/双声道 PCM16/24/32 与 float32 WAV，保留原采样率，不修改原文件。其他格式先通过明确的转换工具转换，原件单独保留。以下是元数据 JSON 的示例。

```json
{"name":"Wood hit","source":{"provider":"Publisher","url":"https://example.org/sound","author":"Author","license":"CC0","licenseUrl":"https://creativecommons.org/publicdomain/zero/1.0/","quality":"original","retrievedAt":"2026-11-05T00:00:00Z"}}
```

替换为实际核对信息后运行：

```sh
node scripts/cli.mjs import-wav --audio original.wav --metadata source.json --out wood.soundforge
```

在线已有文件时可通过 `sound_import_audio` 插入对应 base64 与来源信息；无需上传到第三方。

## 多采样乐器

使用 `instrument --manifest instrument.json --out instrument.soundforge`，下面的 manifest 演示一条映射。

```json
{"schema":"momo.soundforge.instrument-input/v1","name":"Piano","instrumentId":"piano","duration":3,"bpm":120,
 "regions":[{"file":"piano-c4.wav","rootMidi":60,"keyLow":60,"keyHigh":60,"velocityLow":1,"velocityHigh":127,"articulation":"sustain","roundRobin":0,"tuneCents":0,"gainDb":0,"releaseSeconds":0.2,"source":{"provider":"Publisher","url":"https://example.org/piano","author":"Author","license":"CC0","licenseUrl":"https://creativecommons.org/publicdomain/zero/1.0/","quality":"original","retrievedAt":"2026-11-05T00:00:00Z"}}],
 "notes":[{"id":"n1","instrumentId":"piano","midi":60,"start":0,"duration":1,"velocity":80,"articulation":"sustain"}]}
```

路径相对 manifest 文件解析；输出工程包含按内容 ID 去重的完整音频依赖，不依赖原路径。映射必须来自真实录音清单，示例默认只覆盖根音，不虚构音域。工具验证原生资源预算和映射格式，validate 再检查每个音符的覆盖/尾音问题。不要逐录音独立归一化以破坏力度层动态。

## 原创旋律练习

`assets/lesson-recipes.json` 保留 melody-design 的 31 组原创 A/B 音符数据。运行 `lesson --id e01-a --out e01-a.soundforge`，再 render。用于解释音高、节奏和音阶等机制，都是基础合成实验，不冒充真实乐器。

## 创建可导入的音源资源

`resource-validate`、`resource-pack`、`resource-render`、`resource-project` 支持合成器算法、乐器定义和音乐／音效资源。先查 `schema.resources`，步骤和示例见 [音源资源](resources.md)。
