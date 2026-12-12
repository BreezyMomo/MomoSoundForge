# 长笛五音动机 / Five-note flute motif

[试听原示例](phrase.wav) · [乐器与音符](../../../docs/instruments.md) · [获取 Skill](../../../docs/ai-authoring.md) · [Get the Skill](../../../docs/ai-authoring.en.md)

## 打开可编辑工程 / Open the editable project

这里的 `phrase.soundforge` 是带采样的早期 JSON 文件。当前编辑器需要打包后的工程。把该文件复制到解压后的 `momo-sound-forge/`，与 `SKILL.md` 放在一起，用 Node.js 22+ 在该目录运行以下命令。输出文件名必须尚未使用。

This copy of `phrase.soundforge` stores the score and samples as legacy JSON. To open it in the current editor, copy it next to `SKILL.md` in the extracted `momo-sound-forge/` directory. Run these commands there with Node.js 22+ and unused output names.

```sh
node scripts/cli.mjs resource-project --input phrase.soundforge --out flute-portable.soundforge
node scripts/cli.mjs validate --input flute-portable.soundforge
node scripts/cli.mjs render --input flute-portable.soundforge --out flute-preview.wav
```

在编辑器中点 **打开工程**，选择 `flute-portable.soundforge`。工程长 3 秒，速度为 120 BPM。`flute-preview.wav` 是当前引擎的渲染结果，原示例 `phrase.wav` 保留供对照。

Choose **Open project** and select `flute-portable.soundforge`. The project is three seconds long at 120 BPM. Compare the current render in `flute-preview.wav` with the original example in `phrase.wav`.

## 只用长笛音色 / Use just the instrument

打开一条乐器轨的音符网格，在 **乐谱工具 → 乐谱文件与时长 → 导入乐器定义** 选择 `instrument.sfinstrument`。想复现五音动机时，先在空谱面把速度设为 120 BPM，再导入 `notes.json`。**导入音符 JSON** 会替换该谱面全部音符，保留当前速度。

In a track’s note grid, use **Score tools → Score files and duration → Import instrument definition** to load `instrument.sfinstrument`. To reproduce the motif, use an empty score at 120 BPM and load `notes.json` with **Import notes JSON**. This replaces every note in that score and keeps its current tempo.

## 录音与映射 / Recordings and mapping

录音来自 [VSCO 2 Community Edition](https://versilian-studios.com/vsco-community/)，CC0-1.0。感谢 Versilian Studios / Sam Gossner 及原库贡献者。使用 A4、E5、C6 三个根音的断奏录音，每个根音包含三档实际力度和两个重复样本。音域沿用原映射，未填补采集集合的空缺，未启用持续循环或模拟连奏。[转换记录](conversion.json)保留来源、许可、原始轮替和循环字段。持有外部采集清单时可按[转换说明](../../../docs/instruments.md#远程音库与本地导入)重新生成示例。

Recordings by Versilian Studios / Sam Gossner and contributors, released under CC0-1.0. Each staccato root (A4, E5, C6) has three velocity layers and two takes. The original key ranges and gaps remain. Sustain looping and simulated legato are off. See [conversion.json](conversion.json) for source, license and mapping details.

五音动机为本项目原创，用重复、上行变化与力度对比演示采样选择，尚未进行主观音质评审。

The original motif demonstrates sample selection through repetition, a rising variation and changes in velocity. It has not undergone a subjective sound-quality review.
