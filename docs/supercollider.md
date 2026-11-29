# SoundForge 的离线 SuperCollider 乐器

在原编辑器左侧选择「SuperCollider 程序乐器」中的空灵鼓或笛音。写好音符后，点轨道网格上方的乐器名称，选择「更换乐器」，点候选乐器旁的「试听当前乐句」，听它和伴奏合演当前两小节。关闭窗口会结束试听。「应用到当前声部」确认更换，之后可以撤销。在发行版状态栏显示「已可离线使用」后，断网刷新也可创作、保存工程和导出 WAV。

发声使用 SuperSonic 对 SuperCollider scsynth 的 WebAssembly 移植。引擎随网页发行，完整大小约 2.7 MB，首次由同源服务缓存。本机 Node 工具包带有相同的引擎。乐器工程携带编译后的 SynthDef、音域、演奏法、力度和时值。固定版本的编辑器只接受这两份已校验的发声定义。旧的公式乐器保留原音色，选用新的程序乐器后才更新当前声部。

一次提交整个声部的音符事件，按 128 帧一块驱动引擎。空灵鼓默认自然衰减，笛音随按住时长换气，相接的不同音高可在同一次吹奏中换指。波形、试听与 WAV 共用工程渲染。比较音色时，乐句播到试听范围末尾即停止。调整工程时长可导出完整余音。

## 版本、源码和重建

- 固定 npm 包为 `supersonic-scsynth-core@0.99.0`，WASM 路径为 `wasm/clockwork-scsynth.wasm`。包内 LICENSE 和两份 SBOM 记录了版权、许可证和构建依赖。合成代码沿用 GPL-3.0-or-later，含 Clockwork 的组合运行时按 AGPL-3.0-or-later 分发。
- 上游及构建脚本在 [SuperSonic 固定源码](https://github.com/samaaron/supersonic/tree/ddf37085585a0aa6df6cbc4bb36689ae02b75330) 和 [Clockwork 固定源码](https://github.com/samaaron/clockwork/tree/d6f7b25e37cdaea9c0570e779b9b7a9fdb717965)。检出 SuperSonic 指定提交后运行 `git submodule update --init --recursive`，再按 [该版本的构建说明](https://github.com/samaaron/supersonic/blob/ddf37085585a0aa6df6cbc4bb36689ae02b75330/docs/BUILDING.md) 构建 Web 目标。
- 对应源码归档可分别下载 [SuperSonic 源码包](https://github.com/samaaron/supersonic/archive/ddf37085585a0aa6df6cbc4bb36689ae02b75330.tar.gz) 和 [Clockwork 源码包](https://github.com/samaaron/clockwork/archive/d6f7b25e37cdaea9c0570e779b9b7a9fdb717965.tar.gz)。解包时把后者放入前者的 `clockwork/`。
- 本项目的乐器源码、已编译定义和适配器在 `src/supercollider/`。用 sclang 3.14.1 运行 `node tools/compile-sc-voices.mjs /path/to/sclang` 可以重新生成 `definitions.json`。正常开发用 `npm ci`、`npm test`、`npm run build` 即可，用户机器无需安装桌面版 SuperCollider。
