# FM 铃声与键盘乐器 / FM bell and keyboard instrument

[声音资源与本地库](../../docs/sound-resources.md) · [Sound resources](../../docs/sound-resources.en.md) · [获取 Skill](../../docs/ai-authoring.md) · [Get the Skill](../../docs/ai-authoring.en.md)

- [fm-bell.sfsynth](fm-bell.sfsynth) 保存调频铃声的生成算法。调节 **Brightness** 可以改变明亮度。
- [fm-bell-keys.sfinstrument](fm-bell-keys.sfinstrument) 将同一音色映射到 C2–C7，打开后可以自己写旋律。

The synth exposes a **Brightness** control. The instrument maps that synth across C2–C7. Both definitions work without external recordings.

## 导入声音资源库 / Import into Sound resources

解压 Skill，进入含有 `SKILL.md` 的 `momo-sound-forge/` 目录。安装包的 `assets/resources/` 已包含这两个定义。用 Node.js 22+ 运行以下命令，输出文件名需尚未使用。

The extracted Skill includes both definitions under `assets/resources/`. Run these commands with Node.js 22+ from the directory containing `SKILL.md`. Use new output names on each run.

```sh
node scripts/cli.mjs resource-pack --input assets/resources/fm-bell.sfsynth --out bell.sfresource
node scripts/cli.mjs resource-pack --input assets/resources/fm-bell-keys.sfinstrument --out bell-keys.sfresource
```

在 **声音资源库 → 管理资源 → 新建与导入 → 导入文件** 选择生成的 `.sfresource`，试听后保存到本地库。若只想把乐器加进现有乐谱，可在音符网格的 **乐谱工具 → 乐谱文件与时长 → 导入乐器定义** 直接选择 `fm-bell-keys.sfinstrument`。

In **Sound resources → Manage resources → Create or import → Import file**, choose a generated `.sfresource`, preview it and save it to a local library. To add just the instrument to an existing score, open the note grid and choose **Score tools → Score files and duration → Import instrument definition**. Select `fm-bell-keys.sfinstrument` directly.

## 试听与写旋律 / Preview and write a melody

```sh
node scripts/cli.mjs resource-render --input bell-keys.sfresource --out bell-keys.wav
node scripts/cli.mjs resource-project --input bell-keys.sfresource --out bell-keys.soundforge
```

`bell-keys.wav` 用临时乐句演示音色。用 **打开工程** 载入 `bell-keys.soundforge` 后，在空白乐谱中写入音符即可播放。

The WAV uses a temporary phrase to demonstrate the sound. Choose **Open project** to load `bell-keys.soundforge` and add notes to its empty score before pressing Play.

生成算法为本项目示例代码，尚未进行主观音质评审。

These example algorithms were written for this project and have not undergone a subjective sound-quality review.
