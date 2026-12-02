# 离线原生工具

Node.js 22+，无需 npm install 或源码仓库。脚本与编辑器来自同一引擎源码。输出文件必须不存在，防止覆盖用户作品；更新时使用新的输出名。

```sh
node scripts/cli.mjs help
node scripts/cli.mjs schema
node scripts/cli.mjs catalog --query 捡钱
node scripts/cli.mjs fetch-sound --id bundled:sc-coin-pickup --out pickup.soundforge
node scripts/cli.mjs validate --input pickup.soundforge
node scripts/cli.mjs render --input pickup.soundforge --out pickup.wav
```

`catalog` 的 `sounds` 列出可读取的资源。把实际返回的 ID 传给 `fetch-sound`，即可得到带声音层的工程。有了编辑方案后，把符合 `schema` 的操作数组保存为 `edits.json`，再运行 `node scripts/cli.mjs edit --input pickup.soundforge --operations edits.json --out pickup-v2.soundforge`。`render` 输出原生 WAV、峰值和 RMS。需要多格式成品时使用连接页面的导出工具。

随附的 SuperCollider 音效和乐器可直接离线检索、取出和试听。点听一个乐器时先取资源，再生成临时试听乐句。

```sh
node scripts/cli.mjs catalog --query 中音笛
node scripts/cli.mjs fetch-resource --id bundled:sc-minidizi-tenor2 --out dizi.sfresource
node scripts/cli.mjs resource-render --input dizi.sfresource --out dizi.wav
```

制作自己的乐谱时，用 `resource-project --input dizi.sfresource --out dizi.soundforge` 生成空谱，再写音符。查询外部音库时用 `catalog --url INDEX_URL --query TERM`，选中后用 `remote-fetch --url INDEX_URL --id ENTRY_ID --out sound.sfresource` 取得该库资源和完整依赖。两个命令都使用库的目录网址。

`.soundforge` 和 `.sfresource` 都是带依赖的 ZIP 包，用 CLI 打开。自写定义 JSON 可用 `resource-pack` 封存。

若随附目录与网页版本不同，重新下载网页的 Skill。CLI 可离线检索随附目录和读取用户提供的资源包。录音乐器首次从目录导出资源包需要联网获取采样。浏览器内的「我的版本」需通过已连接页面查询，或先从网页导出。

## 导入原始 WAV

支持单/双声道 PCM16/24/32 与 float32 WAV，保留原采样率，不修改原文件。其他格式先通过明确的转换工具转换，原件单独保留。元数据 JSON：

```json
{"name":"Wood hit","source":{"provider":"Publisher","url":"https://example.org/sound","author":"Author","license":"CC0","licenseUrl":"https://creativecommons.org/publicdomain/zero/1.0/","quality":"original","retrievedAt":"2026-11-05T00:00:00Z"}}
```

替换为实际核对信息后运行：

```sh
node scripts/cli.mjs import-wav --audio original.wav --metadata source.json --out wood.soundforge
```

在线已有文件时可通过 `sound_import_audio` 插入对应 base64 与来源信息；无需上传到第三方。

## 多采样乐器

使用 `instrument --manifest instrument.json --out instrument.soundforge`，manifest 格式：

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
