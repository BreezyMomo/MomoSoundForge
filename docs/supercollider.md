# SoundForge 的离线 SuperCollider 乐器与音效

原编辑器左侧的「声音资源库」可按名称搜索、筛选「游戏音效」或点星标收藏。点名称旁的播放键听默认声音，点「调节」拖动滑杆，松手即可试听。点「加入作品」后，仍可在右侧「声音」页调整。从声音层的「添加」菜单也可浏览这些音效。每种音效都可离线生成。

| 用途 | 音效及可调内容 |
| --- | --- |
| 界面反馈 | 焦点移动的轻触清晰度、界面确认的清脆度、界面返回的回落时长、操作被拒绝的提示强硬度 |
| 物品拾取 | 金币拾取的余响、能量吸收的汇聚时长 |
| 角色移动 | 街机起跳的上扬幅度 |
| 攻击与命中 | 快速挥动的快慢、能量弹发射的脉冲锐度、金属格挡的余响 |
| 场景交互 | 传送门的开启时长 |

在编辑器左侧的「声音资源库」按「乐器」筛选，或搜索空灵鼓、笛音。点名称旁的播放键试听，点「用它演奏」添加乐器轨道。写好音符后，点轨道网格上方的乐器名称，选择「更换乐器」，点候选乐器旁的播放键，听它和伴奏合演当前乐句。关闭窗口会结束试听。「应用到当前声部」确认更换，之后可以撤销。在发行版状态栏显示「已可离线使用」后，断网刷新也可创作、保存工程和导出 WAV。

发声使用 SuperSonic 对 SuperCollider scsynth 的 WebAssembly 移植。引擎随网页发行，完整大小约 2.7 MB，首次由同源服务缓存。本机 Node 工具包带有相同的引擎。乐器工程携带编译后的 SynthDef、音域、演奏法、力度和时值。固定版本的编辑器会校验乐器和游戏音效的发声定义。旧的公式乐器保留原音色，选用新的程序乐器后才更新当前声部。

一次提交整个声部的音符事件，按 128 帧一块驱动引擎。空灵鼓默认自然衰减，笛音随按住时长换气，相接的不同音高可在同一次吹奏中换指。波形、试听与 WAV 共用工程渲染。比较音色时，乐句播到试听范围末尾即停止。调整工程时长可导出完整余音。

## 自己编写音源

在声音资源库点「管理资源 → 新建与导入 → 新建音源 → 用代码创建」，可直接修改铃音示例并试听。已有源码可从「新建与导入 → 导入文件」选择 `.scd`。每个文件放一个 `SynthDef`。代码和错误行号都在编辑器里，支持的语法可以就地展开。点「添加声音层」直接使用，或保存到本地库供乐器绑定。导出资源包会保留可编辑源码；「下载 .scd 源码」单独下载文本。

源码上方的「可调参数」自动读取 SynthDef 参数声明。例如铃音里的 `brightness` 改变高音分量，`tail` 控制衰减秒数。拖滑杆或输入数值会同步修改源码里的默认值，可以立即点「试听」。展开「设置」可调整最小值、最大值和步长。「添加参数」时可以同时填写代码变量名（如 `shimmer`）和显示别名（如「闪烁感」）。在发声公式里使用变量，声音层的滑杆就能调节它。已有参数也能直接点击滑杆左侧带铅笔的名称修改别名。声明中的 `out` 和 `gate` 由引擎管理，`freq` 和 `life` 的默认值在「试听音高与时长」设置。演奏时音高和时值跟随乐谱。

加入作品后，选中声音层，在右侧「声音 → 合成参数」可独立调节该层参数。用作乐器时，各映射的数值也可单独设置。资源包和工程保留名称、范围和步长，单独下载的 `.scd` 保留参数声明及其默认值。

在「新建与导入 → 新建乐器」中可选择音域，点音名试奏。要把自己的代码做成乐器，点「用代码创建」，粘贴源码或直接导入 `.scd`，随后便可在同一页点琴键试奏。「更换音源」支持当前作品里的合成声音层和资源库中的音源。如果整件乐器共用一个音色，「乐器音色」会显示该音源定义的参数名和范围。松开滑杆会用刚才试奏的音高试听，调整只记入这件乐器。使用多音区或力度分层的乐器，在「详细映射」里分别设置。

浏览器在本机将静态 SynthDef 编译为引擎可读的图，再交给同一离线 scsynth 渲染。支持参数、变量、四则运算、声道数组、振荡器、噪声、滤波器、Line／XLine、EnvGen 包络和立体声输出。每份源码最多 8192 个字符、64 个合成单元。包含语言端循环、Pattern、启动服务器或额外插件的脚本超出当前语法范围。工程或音源存储源码和编译器版本标识，重开时使用同一编译规则。二进制格式遵循 [SuperCollider Synth Definition File Format](https://doc.sccode.org/Reference/Synth-Definition-File-Format.html)。

## 版本、源码和重建

- 固定 npm 包为 `supersonic-scsynth-core@0.99.0`，WASM 路径为 `wasm/clockwork-scsynth.wasm`。包内 LICENSE 和两份 SBOM 记录了版权、许可证和构建依赖。合成代码沿用 GPL-3.0-or-later，含 Clockwork 的组合运行时按 AGPL-3.0-or-later 分发。
- 上游及构建脚本在 [SuperSonic 固定源码](https://github.com/samaaron/supersonic/tree/ddf37085585a0aa6df6cbc4bb36689ae02b75330) 和 [Clockwork 固定源码](https://github.com/samaaron/clockwork/tree/d6f7b25e37cdaea9c0570e779b9b7a9fdb717965)。检出 SuperSonic 指定提交后运行 `git submodule update --init --recursive`，再按 [该版本的构建说明](https://github.com/samaaron/supersonic/blob/ddf37085585a0aa6df6cbc4bb36689ae02b75330/docs/BUILDING.md) 构建 Web 目标。
- 对应源码归档可分别下载 [SuperSonic 源码包](https://github.com/samaaron/supersonic/archive/ddf37085585a0aa6df6cbc4bb36689ae02b75330.tar.gz) 和 [Clockwork 源码包](https://github.com/samaaron/clockwork/archive/d6f7b25e37cdaea9c0570e779b9b7a9fdb717965.tar.gz)。解包时把后者放入前者的 `clockwork/`。
- 本项目的乐器源码、已编译定义和适配器在 `src/supercollider/`。用 sclang 3.14.1 运行 `node tools/compile-sc-voices.mjs /path/to/sclang` 可以重新生成 `definitions.json`。正常开发用 `npm ci`、`npm test`、`npm run build` 即可，用户机器无需安装桌面版 SuperCollider。
