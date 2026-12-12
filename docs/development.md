[简体中文首页](../README.md) · [English overview](../README.en.md)

## 本地运行 / Local development

需要 Node.js 22+。`vendor/` 已包含固定版本的 MomoWorkbench。应用提供声音引擎、编辑器和资源协议，安装依赖时会获取锁定版本的 SuperCollider 音库。首次安装需要网络。

Use Node.js 22 or later. The pinned MomoWorkbench is in `vendor/`. The app provides the audio engine, editor and resource protocol. The first install needs network access to fetch dependencies including the pinned SuperCollider library.

```sh
npm ci
npm run dev
```

开发默认端口为 5180。`npm run preview` 在 4180 预览构建后的 `dist/`。两者的浏览器存储相互独立。跨端口复测请保存并打开同一份 `.soundforge`。

Development defaults to port 5180. `npm run preview` serves the built `dist/` on port 4180. Each origin has separate browser storage. Open the same saved `.soundforge` file to compare the two.

## 验证 / Validation

```sh
npm test
npm run build
```

`npm test` 运行 Vitest 的 `unit` 项目。`npm run build` 先检查类型，再由 Vite 构建站点。改动编排或导出时可先分组定位问题，交互和听感还需在真实浏览器核对。

`npm test` runs the Vitest `unit` project. `npm run build` checks types and builds the site with Vite. Use these focused checks during development, then verify interactions and listen in a real browser.

```sh
npm test -- tests/phraseBlocks.test.ts tests/phraseSelection.test.ts tests/trackGridTime.test.ts tests/trackLayout.test.ts tests/projectTempo.test.ts
npm test -- tests/parameterAudition.test.ts tests/editAudition.test.ts tests/phraseAudition.test.ts tests/automationGain.test.ts
npm test -- tests/loopBars.test.ts tests/playback.test.ts tests/exportRange.test.ts tests/exportPair.test.ts tests/encodeAudio.test.ts
```

### 多轨回归 / Multitrack regression checks

用一份六轨配乐测试，包含晚进入的乐器、留空的小节和至少一条带静音点的音量曲线。另用无 BPM 的短音效检查秒刻度。乐句坐标、整组提交和换乐器的实现边界见[乐器声部与乐句编排](instruments.md)。

Use a six-track project with a late entrance, empty bars and a gain curve with a zero point. Also check the seconds ruler with a short effect that has no tempo. See [instrument and phrase editing](instruments.md) for timing, grouped edits and instrument replacement.

| 检查 | 预期结果 | Browser check |
| --- | --- | --- |
| 布局与偏好 | 在 1280 × 720 检查紧凑轨头、缩放、横向滚动和音符对齐。切换轨高与乐句视图，进入「专注编排」后按 Esc 退出，核对原面板布局、工程内容和撤销栈。 | At 1280 × 720 check compact headers, zoom, scrolling and note alignment. Change view and height, then enter and exit Focus. Verify panel restoration and unchanged project history. |
| 批量编排 | 跨轨选择有间隔的乐句，先移到冲突位置，再复制到空位。前者整组拒绝，后者一次撤销全部恢复。双击空位后直接退出，片段不得延长。 | Move a spaced selection into a conflict, then copy it into free slots. Verify all-or-none changes and one undo. Opening an empty slot alone must preserve clip length. |
| 自动试听与混音 | 连续调节音量，松手后只听最终值。试听不挪动编辑游标。比较「单听此轨」与「放入全曲」，取消换乐器后核对静音和独奏。曲线整体缩放应保留比例和零点。 | Drag gain and listen for one final preview without moving the edit cursor. Compare Track only and In the mix. Cancel replacement and check mute, solo and proportional gain scaling. |
| 循环与交付 | 以 120 BPM 设置 4 小节、重叠 0.1 秒，预留足够空间。选区应长 8.1 秒，实际单圈 8 秒。重开工程后试听接缝，再比较同设置下 ZIP 内的两版 WAV 和各自单独导出的文件。 | At 120 BPM, four bars with 0.1 s overlap need an 8.1 s selection and yield an 8 s cycle. Reopen, listen across the seam and compare both WAVs in the ZIP byte-for-byte with separate exports using the same settings. |

### 试听与导出的边界 / Playback and export boundaries

- [自动试听](../src/useParameterAudition.ts)默认开启。拖动释放或连续输入停顿 220 毫秒后，最新一次请求才执行。后续修改、取消或页面失焦会中止旧请求。[试听窗口](../src/editAudition.ts)通常取附近两小节，限制在 2–6 秒，无 BPM 时取 4 秒，短作品取实际长度。乐句选区和单音有各自的范围。临时切片的边缘淡化不改原始渲染。生成失败时保留的旧波形仅供查看，不用于试听或导出。
- [循环边界](../src/loopBars.ts)按可听单圈计算，右端需额外容纳重叠。空间不足时检查缩短或取消重叠的确认。播放与导出共用 [`loopFrames`](../src/exportAudio.ts) 的帧取整和重叠算法。循环版跳过保留尾音、裁静音与末尾补静音。
- 有循环范围时，导出框按当前播放范围初始化。[两版导出](../src/exportPair.ts)分别编码完整作品和循环版，仅在两版成功后返回 `*_full_loop.zip`。其中包含 `*_full`、`*_loop` 两个音频文件。这个 ZIP 用于交付音频，继续编辑请保存 `.soundforge`。

Automatic preview is on by default. The latest edit plays after a 220 ms pause following release or input. Further edits, cancellation or loss of focus cancel pending work. A typical preview covers two bars clamped to 2–6 seconds, or 4 seconds without tempo, bounded by available audio. Notes and selected phrases have their own ranges. Fades affect only the excerpt. A stale waveform can remain visible after a failed render but cannot supply playback or export.

Loop playback and export share frame rounding and overlap handling. Check the confirmation when there is too little space for the overlap. Tail preservation, silence trimming and appended silence apply only to the full work. With a loop region, the export dialog starts on the playback range. Export both returns `*_full_loop.zip` only after both files encode successfully. Save a `.soundforge` project separately for editing.

## 打包和验证 Skill / Build and check the Skill

编辑 [Skill 源文件](../skills/momo-sound-forge/SKILL.md)、[离线命令](../tools/ai-cli.ts)或[实时服务](../tools/ai-server.mjs)后，在仓库根目录运行以下命令。开发和站点构建也会自动执行[打包脚本](../tools/build-ai-skill.mjs)。

After editing the Skill, CLI or live server, run these commands from the repository root. Development and production builds also package the Skill automatically.

```sh
npm test -- tests/aiCli.test.mjs tests/aiServer.test.mjs tests/aiAuthoring.test.ts tests/aiCapabilities.test.ts
npm run ai:build
```

把生成的 `public/ai/momo-sound-forge.zip` 解压到仓库外的空目录，进入内含 `SKILL.md` 的文件夹。按[AI 创作指南](ai-authoring.md)运行两音确认声示例。检查工程可打开、两层起点为 0 和 0.12 秒、WAV 时长为 0.5 秒。`inspect` 应返回工程快照和乐器问题，省略采样 PCM。只提交源文件，生成的 ZIP 由构建产出。

Extract `public/ai/momo-sound-forge.zip` into a fresh directory outside the repository. From the folder containing `SKILL.md`, run the two-note example in the [AI guide](ai-authoring.en.md). Reopen the project and check the layer starts at 0 and 0.12 seconds and a WAV length of 0.5 seconds. Check that `inspect` reports the project and instrument issues without sample PCM. Keep the generated ZIP out of source control.

## 音源分发 / Library distribution

随附乐器与远程订阅分开加载。浏览器首次遇到[官方实录音效目录](../src/officialSoundLibraries.ts)时，[订阅管理器](../src/remoteSubscriptions.ts)会加入一次，并尊重之后的停用或移除。其他音库可按 URL 订阅。远程目录使用 `momo.remote-sound-library/v1`，按 `libraryId` 识别音库，运行时校验目录、资源图和完整音频依赖。

Bundled instruments load independently of subscriptions. The browser installs the official effects recording catalog once and remembers subsequent disabling or removal. Other catalogs can be added by URL. Remote catalogs use `momo.remote-sound-library/v1` and identify libraries by `libraryId`. The application validates catalogs, resource graphs and audio dependencies at runtime.

主工程不生成或提交 `samples/`、`sound-assets.lock.json`、`src/data/builtin-catalog.json` 或 `public/sound-library/`。用户可以把远程资源下载到自己的个人库，之后离线编辑和分享。
The app repository does not generate or commit `samples/`, `sound-assets.lock.json`, `src/data/builtin-catalog.json` or `public/sound-library/`. Users can download remote resources into their personal library for offline editing and sharing.

## GitHub Pages

`.github/workflows/pages.yml` 安装依赖、运行测试、构建并发布编辑器。用户订阅的跨域目录需要支持 CORS。
The Pages workflow installs dependencies, tests, builds and publishes the editor. User-subscribed cross-origin catalogs must support CORS.
