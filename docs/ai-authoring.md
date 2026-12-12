# 用自己的 AI 创作声音

[English](ai-authoring.en.md) · [使用手册](user-guide.md) · [声音资源](sound-resources.md) · [Skill 入口](../skills/momo-sound-forge/SKILL.md)

Momo Sound Forge 提供声音引擎、音库、创作 Skill 和本机连接服务。模型由你自己的 AI 客户端提供。网页不要求填写模型密钥。

## 选择工作方式

| 想做的事 | 从哪里开始 | 得到什么 |
| --- | --- | --- |
| 让 AI 调整打开的作品 | 编辑器顶部 **AI 工具**，连接当前页面 | 可撤销的工程修改、试听、候选和浏览器下载 |
| 让 AI 只看可用音源 | **AI 工具 → 导出声音目录** | `sound-catalog.json` 含随附库和已加载订阅的资源 ID、名称和说明，不能直接播放 |
| 只处理本地文件 | 下载并解压 Skill，用 Node.js 22+ 运行命令 | 可编辑的 `.soundforge`、`.sfresource` 或原生 WAV，无需打开网页 |
| 从同一首作品导出循环版与整首 | 在编辑器设置循环区域后，用 **导出… → 导出两版（ZIP）** | 压缩包中有两份音频。MCP 也能分两次导出，详见[交付](#delivery) |

## 连接当前页面

1. 在要编辑的作品里点 **AI 工具 → 下载 Skill ZIP**。把解压出的 `momo-sound-forge` 文件夹放进客户端的技能目录，重新加载 Skill。支持文件夹选择的浏览器也可点 **选择技能目录并安装…**，安装器会备份有变更的已有文件。
2. 点 **复制说明**，把说明发给 AI。它需要在运行浏览器的电脑上用 Node.js 22+ 启动本机服务。安装包已包含脚本、引擎和依赖，运行时无需安装源码或 npm 包。
3. 服务启动后点 **连接当前页面**。将面板里的 **MCP 配置** 添加到支持 Streamable HTTP 和自定义请求头的客户端，刷新工具列表。配置含本次服务的凭据，勿放入截图、公开仓库或工程文件。
4. 让 AI 用 `sound_pages` 确认页面名称、来源和 pageId，再读取 `sound_schema` 和 `sound_capture`。多页同名时先核对目标。关闭面板会保持连接，刷新或断开后需重新连接，服务重启后还要更新 MCP 配置。

也可以在解压后的 `momo-sound-forge/` 目录手动启动。以下示例适用于该本地开发地址。

```sh
node scripts/server.mjs --port 8799 --allow-origin http://127.0.0.1:5180
```

`--allow-origin` 取编辑器地址的协议、主机和端口，不含路径或作品编号。比如正式站用 `https://breezymomo.github.io`。`localhost` 与 `127.0.0.1` 是不同来源，需同时使用时重复传入该选项。服务只监听本机回环地址。纯云端客户端无法直接访问本机服务，可改用文件交付。

## 三个可以直接尝试的请求

> 找一个捡钱的声音，先让我听。不要改当前作品。

AI 可用 `sound_catalog` 搜「捡钱」，用返回的 ID 在 `sound_resources` 里核对「金币拾取」。查找结果提供名称、用途和控件。查找本身不会播放音频。想先试听时可在声音库点卡片，或在安装包中运行下方离线示例。

> 让吉他整体轻一点，保留原来的强弱变化和其他声部。修改前后各给我听四小节。

先核对轨道和组合控件。如果音量由自动化驱动，按比例缩放所有增益点，保留静音点、时间和其他曲线。连接页面时先渲染原版，再执行一批 `sound_edit`，使用返回的新快照渲染相同区间。一个有效批次占一次撤销。手动修改会让旧快照失去写入资格。

> 用现有乐器做一段明快的村庄音乐。120 BPM，16 小节循环，另写自然结尾，整首 35 秒。旋律和伴奏分轨，保留可编辑工程。

先查可用乐器的音域、力度和奏法。音符用拍，轨道位置和作品窗口用秒。四拍一小节时主体为 32 秒。若从零开始、首尾重叠 0.25 秒，选区到 32.25 秒。先听接缝，再听整首收尾。详细换算与参数见 [Skill 编排和交付](../skills/momo-sound-forge/references/arrangement.md)。

<a id="delivery"></a>
## 试听和交付

| 入口 | 能力和限制 |
| --- | --- |
| `sound_render` | 默认返回原生 WAV。用 `node` 单听一层，或用 `start`、`end` 听指定秒数。原生模式下指标对应请求的整个作品或节点。 |
| `sound_render` 加 `output:"export"` | 返回按设置处理和编码的成品，指标在编码前计算。不能同时要求区间或 `beforePolish`。超过 8 MiB 试听预算会报错，可改用短段原生试听或显式导出。 |
| `sound_export` | 在连接页面中下载 WAV、OGG、MP3 或 FLAC。默认另存工程，只要音频时传 `includeProject:false`。一次性的设置不改变用户偏好。 |
| `sound_variants` | 按种子生成 1–5 个候选，支持指定子组合。试听后用 `sound_apply_variant` 应用。向 `sound_export` 传 `variantSetId` 可批量导出候选音频、清单和可选工程。 |

用 MCP 分别导出循环与整首时，显式传 `settings.loopOnly:true` 和 `false`，并用两个不同的 `prefix`。MCP 单次导出会追加 `_01`。网页的 **导出两版（ZIP）** 才会一次生成 `_loop` 和 `_full` 两份文件。循环版需要实际的工程循环区域，忽略保留自然尾音、裁静音和追加静音。详见[导出设置](user-guide.md#export)。

编辑器的乐句选择、专注视图和整首速度联动属于界面操作。AI 修改乐句时按现有乐器映射改写音符，不能把界面名称当成命令。更多批次、嵌套控件、修饰对比及文件格式见[实时接口说明](../skills/momo-sound-forge/references/live-editor.md)。

## 不连接页面也能试

以下命令在解压后的 `momo-sound-forge/` 目录运行。输出文件必须尚不存在。先查实际 ID，再取出资源并生成试听。

```sh
node scripts/cli.mjs catalog --query 捡钱
node scripts/cli.mjs fetch-resource --id bundled:sc-coin-pickup --out coin.sfresource
node scripts/cli.mjs resource-render --input coin.sfresource --out coin.wav
```

也可以从零创建一个两音确认声。随包的 [confirmation.json](../skills/momo-sound-forge/assets/confirmation.json) 把两声分开，第二声晚 0.12 秒进入。

```sh
node scripts/cli.mjs new --name Confirm --out blank.soundforge
node scripts/cli.mjs edit --input blank.soundforge --operations assets/confirmation.json --out confirm.soundforge
node scripts/cli.mjs inspect --input confirm.soundforge
node scripts/cli.mjs validate --input confirm.soundforge
node scripts/cli.mjs render --input confirm.soundforge --out confirm.wav
```

预期得到两层、0.5 秒的工程和一份 WAV。处理已有工程时，从 `inspect` 开始。它只读出混音结构、节点 ID、乐谱、自动化和采样元数据等信息，不包含 PCM。用原工程作为 `edit` 输入，写到新文件。`validate` 的 `valid` 表示结构校验通过，仍需检查 `instrumentIssues` 并实际试听。CLI 的 `render` 输出原生整曲 WAV，不自动裁出循环区。

更多命令见[离线创作](../skills/momo-sound-forge/references/offline.md)，包含多采样乐器、原始 WAV 导入和 31 组原创 A/B 练习。录音乐器首次收齐依赖可能需要联网。

## 资源、隐私和故障排查

- **找不到音色**　先确认订阅已启用且加载成功。默认查随附库和已加载订阅。用户希望查询个人内容时，`sound_resources` 的 `versions` 查浏览器「我的版本」，`local` 查已连接文件夹。保存资源会写入个人库，工程撤销不会移除库条目。
- **页面未出现**　确认本机服务、允许的来源、端口和页面连接。浏览器可能询问本地网络访问权限。更新包后重新加载 Skill，并重启对应服务。
- **操作超时或快照失效**　重新读取当前状态和目录，核对是否已经写入，避免重复插入或保存。一次编辑最多 64 个操作。
- **数据范围**　AI 客户端能收到所请求的工程信息、渲染音频或带采样的文档。按需分享。视频参考提供时间和标记，不提供画面理解。外部检索只向 Freesound 发送查询词，不上传工程。
- **素材授权**　自动检索只支持 Freesound 的 CC0 候选。按需导入的是 MP3 试听版。需要原件时从来源站获取，再通过文件导入。用 **导出作品素材来源** 检查已记录的出处和质量。其他站点的检索流程见[素材来源](../skills/momo-sound-forge/references/sources.md)。

从源码构建时，先在仓库根目录安装依赖。运行 `npm run ai:build` 生成 `public/ai/momo-sound-forge.zip`。开发时也可运行 `npm run ai:serve -- --allow-origin http://127.0.0.1:5180`。仓库内的 `skills/momo-sound-forge/` 是打包输入，CLI 和服务脚本在构建时加入。
