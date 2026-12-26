# 用自己的 AI 创作声音

[English](ai-authoring.en.md) · [使用手册](user-guide.md) · [声音资源](sound-resources.md) · [Skill 入口](../skills/momo-sound-forge/SKILL.md)

Momo Sound Forge 提供声音引擎、音库、创作 Skill 和本机连接服务。AI 作曲可使用自己配置的模型，也可交给外部 AI 客户端。只想试试两种四小节写法时，选[本地乐句 A / B](user-guide.md#mood)即可，无需连接 AI。

在**声音检查**中对齐音量比较改动。连接页面后，可用 `sound_inspect_node` 精简读取一层、`sound_analyze` 分析渲染、`sound_render_batch` 一次试听多个变体。[离线命令](../skills/momo-sound-forge/references/offline.md)提供五套分层模板、WAV / OGG / MP3 / FLAC 导出，以及包含工程与对比清单的批量交付。

## 选择工作方式

| 想做的事 | 从哪里开始 | 得到什么 |
| --- | --- | --- |
| 让 AI 按场景写配乐 | **从感受写配乐 → 选参考或跳过 → [AI 作曲](#compose)** | 1–3 份可试听的原创乐谱。选中一份新建工程后可逐轨修改 |
| 让 AI 调整打开的作品 | 编辑器顶部 **AI 工具**，连接当前页面 | 可撤销的工程修改、试听、候选和浏览器下载 |
| 让 AI 只看可用音源 | **AI 工具 → 导出声音目录** | `sound-catalog.json` 含随附库和已加载订阅的资源 ID、名称和说明，不能直接播放 |
| 只处理本地文件 | 下载并解压 Skill，用 Node.js 22+ 运行命令 | 可编辑的 `.soundforge`、`.sfresource`、四种格式的音频和批量 ZIP，无需打开网页 |
| 从同一首作品导出循环版与整首 | 在编辑器设置循环区域后，用 **导出… → 导出两版（ZIP）** | 压缩包中有两份音频。MCP 也能分两次导出，详见[交付](#delivery) |

## 连接当前页面

在 **AI 工具** 下载并解压 Skill ZIP。安装包已包含脚本、引擎和依赖。在运行浏览器的电脑上准备 Node.js 22+，进入解压后的 `momo-sound-forge/` 目录，按编辑器面板给出的命令启动本机服务。下面的示例适用于本地开发地址。

```sh
node scripts/server.mjs --port 8799 --allow-origin http://127.0.0.1:5180
```

`--allow-origin` 取编辑器地址的协议、主机和端口，不含路径或作品编号。比如正式站用 `https://breezymomo.github.io`。`localhost` 与 `127.0.0.1` 是不同来源，需同时使用时重复传入该选项。服务只监听本机回环地址。纯云端客户端无法直接访问本机服务，可改用文件交付。

服务启动后，在 **AI 工具** 点 **连接当前页面**，也可以在 **AI 作曲** 面板点 **连接本机服务**。关闭 AI 工具面板会保持连接，刷新或断开后需重新连接。自配模型可直接进入[作曲步骤](#compose)。

**使用外部 AI 客户端时**，把 `momo-sound-forge` 文件夹放进客户端的技能目录并重新加载。支持文件夹选择的浏览器可用 **选择技能目录并安装…**，安装器会备份有变更的文件。也可以点 **复制说明** 让客户端代为启动服务。将 **MCP 配置** 添加到支持 Streamable HTTP 和自定义请求头的客户端，刷新工具列表。配置含服务凭据，只提供给受信任的客户端。服务重启后要重新复制配置。

<a id="compose"></a>
## 让 AI 按场景写配乐

1. 在 **从感受写配乐** 输入场景或选感受。试听推荐片段，选 **用这段作参考** 或 **跳过参考，直接试写**，进入 **AI 作曲**。确认已连接本机服务。
2. 填写 1–120 秒的时长，可以填小数。选择 **无缝循环** 或 **自然收尾**。**方案数量**默认为 1，最多 3 个。可以写「同一段旋律，用不同的节奏和乐器」，再选下方一种方式生成。
3. 点方案试听。可以选中 A 写「保留前两小节，低音少弹一点」再改写，点 **回听上一轮** 比较。满意后点 **用 A 新建配乐**。关闭面板或更换方向会清除待选方案，原工程保持不变。

每份乐谱支持 1–16 轨，可用乐器以本轮清单为准。首次使用采样乐器可能需要联网下载。作品保留 AI 写入的速度，编辑器仍每四拍显示一条小节线。时长较长、声部多或合成复杂时，可能达到渲染上限。

试试「小提琴连奏，长音轻揉，第二句渐弱，配轻鼓」。AI 能按随附乐器的演奏法、音域、鼓件和力度层写音符。具有交替录音的音区会按种子和演奏顺序自动轮换。若录音短于要求的长音，候选卡会提醒你缩短音符或换持续音色。

新建配乐后，双击乐句，选中一个持续音符，在音符属性里展开 **演奏表情**。用 **连奏** 或 **断奏** 改变衔接，点 **滑入** 或 **轻揉** 试音高变化，点 **听原音** 和 **听表情** 比较。展开 **微调表情** 可设置滑入和弯音的半音数、揉音深度和颤音速度，还能给单音画 2–8 点相对音量曲线。**重置表情** 只移除当前音符的表情，保留乐器、力度和奏法。固定音高和一次触发的声音按自身设定播放，换回持续音色后可继续调节表情。

**配置自己的模型。** 本机服务会将内置作曲提示和本轮简报发给模型，不会自动读取客户端的 Skill。填入兼容 Chat Completions 的服务地址、模型名和 API 密钥。远程服务使用 HTTPS，地址通常以 `/v1` 结尾。本机回环地址也支持 HTTP，密钥可留空。点 **测试并使用** 会向该模型发送一条简短请求，成功后再点 **生成配乐**。测试和生成都可能收费。密钥仅由本机服务在本次页面连接期间保存在内存里，清除配置、重新配置或断开连接会移除旧密钥。

**外部 AI 客户端。** 点 **交给外部 AI 作曲（MCP）** 发布请求，将复制的说明交给已配好 MCP 的客户端，无需在网页填写模型密钥。仅在页面等待提交时，客户端可用 `sound_music_brief({pageId})` 读取本轮简报，按 `scoreFormat` 写作，再用 `sound_music_submit({pageId, requestId, candidates})` 一次交回 `count` 指定数量的方案。关闭面板、取消、改方向或断开会使请求失效。详细约束见[作曲接口](../skills/momo-sound-forge/references/live-editor.md#music)。

**会发送什么？** 所选模型或外部客户端收到的作曲简报包含场景、感受、时长、方案数量、循环要求、音色偏好、补充说明、语言、乐谱格式和可用乐器的 ID、名称、类别、音域、奏法、鼓件、力度范围及轮替标记。选过参考时还包括听感标签、听众评分及可用的本机分析结果。速度、起音密度和调性等是估计值，分析失败仍可使用评分。改写会附上所选版本、该轮全部乐谱和反馈。简报不含参考录音、当前工程或模型密钥。密钥只用于向指定模型服务认证。

## 三个可以直接尝试的请求

以下是外部客户端直接编辑作品的例子。先关闭作曲面板，用 `sound_pages` 核对作品名、来源与 pageId，再读取 `sound_schema` 和 `sound_capture`。作曲面板打开时，普通工程读取和编辑暂停。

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
| `sound_variants` | 按种子生成 1–5 个候选，支持指定子组合。用 `preserve` 保留音高、时长、音量、声像或音色。试听后用 `sound_apply_variant` 应用。向 `sound_export` 传 `variantSetId` 可批量导出候选音频、清单和可选工程。 |
| `sound_render_batch` | 传入 `setId`，按 `indexes` 指定的顺序试听多个候选，序号从 0 开始。可用 `matchLevels:true` 匹配 RMS。WAV 合计上限 8 MiB。 |

用 MCP 分别导出循环与整首时，显式传 `settings.loopOnly:true` 和 `false`，并用两个不同的 `prefix`。MCP 单次导出会追加 `_01`。网页的 **导出两版（ZIP）** 和离线 `batch` 计划的 `bothRanges:true` 都能一次生成 `_loop` 和 `_full` 两份文件。循环版需要实际的工程循环区域，忽略保留自然尾音、裁静音和追加静音。详见[导出设置](user-guide.md#export)。

在现有作品中选中同轨相邻色块，点[改写乐句](user-guide.md#phrases)，可让自配模型或外部客户端只交回选区内的候选。简报只带所选音符、速度、乐器名称、演奏范围、要求及格式。外部客户端按 `scoreFormat.kind === "phrase"` 返回一个 `{name, notes}`，点**应用所选版本**才写入工程。直接编辑时也可从 `sound_capture` 取 `phraseSelection`，用 `sound_edit` 的 `phrase` 操作修改指定范围。详见[实时接口说明](../skills/momo-sound-forge/references/live-editor.md)。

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
