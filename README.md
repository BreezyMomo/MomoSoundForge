# Momo Sound Forge

<!-- doc-language -->
[简体中文](README.md) · [English](README.en.md)
<!-- /doc-language -->

在浏览器里为游戏做音效和配乐。搜「捡钱」能找到可以直接调节的声音。想给一段剧情配乐，可以先说说希望玩家有什么感受，听几段参考音乐，再挑一段原创乐句到时间轴上细改。

**[打开在线编辑器](https://breezymomo.github.io/MomoSoundForge/) · [使用手册](docs/user-guide.md) · [声音资源](docs/sound-resources.md) · [AI 创作](docs/ai-authoring.md) · [开发与部署](docs/development.md)**

![专注编排视图，六条乐器轨道按小节排列，可跨轨选中乐句](docs/images/workspace.png)

上图用一首六轨作品演示专注编排。时长取决于工程。在线站点以已部署版本为准，体验当前源码可[在本地运行](#local)。

第一次打开时，在编辑器中央的 **开始创作** 选择起点。下次打开会优先恢复上次的本机草稿。点顶栏 **我的作品** 切换作品，或点 **新建工程** 再次选择起点。

## 做一个能放进游戏的音效

1. 选 **做音效**，搜「捡钱」，点 **金币拾取** 试听。
2. 在声音库点 **调节**，改一个参数，用 **试听原声** 和 **试听调整后** 对比。担心连续拾取时太刺耳，可以用 **连发试听 ×3**。导出仍是一声。
3. 点 **导出 WAV** 下载当前调法。要把它和别的声音叠在一起，选 **加入作品**，在轨道上拖动片段，调节音量和出现时间。

想试试物体的轻重和落地材质，点 **新建工程 → 木箱落地**。在时间轴上方换地面、调力度、加入金属零件，打开 **木箱变体** 可以试听并导出一组落地声。

[音效与变体](docs/user-guide.md#sfx) · [导入采样、制作音源和保存个人版本](docs/sound-resources.md)

## 写一段可循环的配乐

1. 点 **从感受写配乐**，输入「回到村庄，终于能安心休息了」，或直接选 **安心**。编辑器会推荐三段匹配的参考音乐。
2. 试听后点 **用这段作参考**。没找到合适的可以 **换一组**，或打开 **配乐情绪地图** 继续找。离线时选 **跳过参考，直接试写**。
3. 想立即试听，选 **本地乐句 A / B**。两段四小节循环里，A 留白更多，B 节奏更密。换参考时，听众评分会影响乐句速度和音色明暗。
4. 想按场景写新配乐，选 **AI 作曲**，写下时长和想听的效果。[接入自己的模型或 MCP 客户端](docs/ai-authoring.md#compose)后，默认生成一个方案，也可选两三个方案对比，再按听感改写。
5. 选好后点 **用 A 新建配乐** 等对应按钮。新工程可以逐轨改音符、换乐器，原工程保持不变。

换参考会保留你的目标感受。AI 作曲会在本机估算参考曲的节奏、音色和强弱等特征。参考录音不会发给模型或加入作品。

也可以用 **村庄夜晚** 模板练习[把四小节扩成八小节](docs/user-guide.md#music)，或在空白工程里自己写。模板需要手动设置循环区域。

| 想做什么 | 在编辑器里怎么做 |
| --- | --- |
| 写第一句 | 在 **乐句** 视图双击空位，点高亮网格落音。写入第一个音符后，片段才会按需延长。单轨工程也可以点 **音符** 展开网格。 |
| 让主旋律和伴奏一起重复 | 按 1、2 或 4 小节分段。Ctrl / ⌘ 点击可跨轨多选，Shift 点击连选同轨乐句。选 **重复到下一段**，或按住 Ctrl / ⌘ 拖动复制。普通拖动会移动选区，保留轨道和间距。 |
| 让吉他轻一点，保留强弱变化 | 普通轨用音量滑杆，有音量自动化的轨点 **曲线**，选 **调低 10%** 再应用。所有点等比调整，静音点保持静音。 |
| 比较音色 | 更换乐器时用同一乐句切换 **单听此轨** 和 **放入全曲**，听满意再应用。 |
| 看清更多小节 | 点 **专注编排** 暂时收起其他面板，按 Esc 恢复布局。切回 **轨道** 可移动整个片段，拖动边缘裁剪播放范围，音高保持不变。 |

[从感受写配乐](docs/user-guide.md#mood) · [乐句编排](docs/user-guide.md#phrases) · [轨道与分组](docs/user-guide.md#tracks) · [乐器与音符](docs/instruments.md) · [视频标记](docs/user-guide.md#video)

## 试听、交付和备份

设置循环区域后，播放栏会显示 **循环版** 和 **整首** 的实际时长。点 **试听接缝** 检查最后一拍接回开头是否自然。打开 **导出…** 会预选当前版本，导出窗口里切换版本也会同步到播放栏。

例如，120 BPM 下的 16 个四拍小节是 32 秒。如果首尾交叉淡化 0.25 秒，要选取 32.25 秒才能得到 32 秒的一圈。作品时长设为 35 秒，就可以在后面另写结尾。整首的最终长度还受尾音和静音设置影响。

| 需要的文件 | 选择 |
| --- | --- |
| 游戏里播放的声音 | **导出…** 选 WAV、OGG、MP3 或 FLAC。设有循环区域时，单版文件名带 `_loop` 或 `_full`。 |
| 同一作品的两种播放方式 | **导出两版（ZIP）** 只含两份音频。循环版跳过裁静音、保留自然尾音和末尾追加静音。变体 ZIP 用于不同声音候选。 |
| 以后继续修改或换设备 | **保存工程** 下载带依赖的 `.soundforge`。要复用单个资源，可导出 `.sfresource`。 |

合成、混音和导出在本机完成。随附的合成音色可在编辑器缓存后离线使用。录音乐器首次加载可能需要联网。草稿、收藏和「我的版本」保存在当前浏览器和站点下，换域名或端口前请备份。个人文件夹库需单独备份。

[循环与接缝](docs/user-guide.md#loop) · [导出设置](docs/user-guide.md#export) · [保存与重开](docs/user-guide.md#start)

## 用自己的 AI 创作

在 **AI 工具** 下载创作 Skill。连接当前页面后，你的 AI 客户端可以查询音库、修改音符与声音层、生成候选、提供试听和导出文件。应用不内置聊天模型。下面是一条配乐请求示例。

> 用现有乐器写一段轻快流畅的村庄配乐。旋律和伴奏分轨，做一段能循环的主体，再留一个自然结尾。先给我试听。

解压后进入 `momo-sound-forge/`，使用 Node.js 22+ 即可离线查音效、生成工程和原生 WAV，无需另装 npm 依赖。实时编辑需要本机服务和支持 Streamable HTTP 请求头的 MCP 客户端。

[安装、连接和常见问题](docs/ai-authoring.md) · [Skill 源文件](skills/momo-sound-forge/SKILL.md) · [离线命令](skills/momo-sound-forge/references/offline.md)

<a id="local"></a>
## 本地运行与部署

需要 Node.js 22 或更新版本。固定版本的 MomoWorkbench 包已放在 `vendor/`，无需克隆其他 Momo 工程。

```sh
npm ci
npm run dev
```

打开终端显示的地址，默认是 `http://127.0.0.1:5180/`。Windows 也可以双击 `start.bat`。

```sh
npm test
npm run build
npm run preview
```

通过 HTTP 或 HTTPS 提供整个 `dist/`。开发和生产构建会自动打包 Skill，单独生成用 `npm run ai:build`。GitHub Actions 在推送到 `main` 后测试、构建并部署。源代码仓库不提交生成的站点或 Skill ZIP。

配乐参考使用 [Cowen 等人的情绪地图](https://doi.org/10.1073/pnas.1910704117)，试听页列出原图与逐曲来源。参考音频单独托管。正式站使用[情绪地图资源仓库](https://github.com/BreezyMomo/MomoSoundForge-assets-emotion-map)的[固定版本](https://github.com/BreezyMomo/MomoSoundForge-assets-emotion-map/releases/tag/cowen-2020-v1)。本地可设置 `VITE_EMOTION_MAP_BASE` 指向支持跨域的资源目录，或在启动和构建前运行 `npm run emotion-map:import -- "<解压后的 Berkeley-Music-Emotion-Map 目录>"`。

## 继续阅读

- **创作**　[使用手册](docs/user-guide.md) · [长笛示例](examples/instruments/flute/) · [声音资源与本地库](docs/sound-resources.md) · [SuperCollider](docs/supercollider.md)
- **工程**　[产品目标](docs/product-vision.md) · [开发与部署](docs/development.md) · [资源交接](docs/handoff-sound-resources.md) · [不可变资源架构](docs/immutable-resource-architecture.md)
- **音库维护**　[多音库规则](docs/remote-sound-libraries.md) · [多音库交接](docs/handoff-multi-libraries.md) · [乐器整理](docs/instrument-library-rules.md) · [内置资源维护](docs/builtin-resource-maintenance.md) · [音库 Pages](docs/github-audio-pages.md)

当前支持多声部编辑、嵌套组合、自动化、固定种子变体、视频参考和自定义布局。可在 **外观** 切换「声夜 · 紫蓝」等主题。专业模式仍是后续方向，目前不提供实时 MIDI 输入、VST 宿主或语音生成。

音库提供各自的来源与许可，导入素材沿用原许可。组件及编码器见 [第三方声明](THIRD_PARTY_NOTICES.md)。[反馈问题](https://github.com/BreezyMomo/MomoSoundForge/issues)时请附复现步骤、浏览器版本，以及可分享的截图或最小工程。
