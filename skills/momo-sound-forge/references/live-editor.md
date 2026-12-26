# 连接与编辑

## 安装和启动

用户从 SoundForge 顶部 AI 工具下载 ZIP，解压后将 `momo-sound-forge` 目录放进其 AI 客户端支持的 Skill 目录，或者使用“选择技能目录并安装”。安装器备份已变更文件。重新加载 Skill 后，准备 Node.js 22+。

从本 Skill 目录运行：

```sh
node scripts/server.mjs --port 8799 --allow-origin http://127.0.0.1:5180
```

`--allow-origin` 必须是用户正在使用的编辑器来源（协议、主机、端口）；可重复指定，不能使用通配符。网页部署在 HTTPS 也可使用本机服务，浏览器可能要求本地网络权限。仅监听 `127.0.0.1`。先 GET `/health` 检查同端口服务；来源需调整时由用户授权的本次服务重启，不能终止不相关进程。在 Windows 后台启动服务用隐藏窗口。

服务启动后让用户点击“连接当前页面”，复制显示的 MCP 配置到支持 Streamable HTTP 的 AI 客户端。配置含本次服务随机令牌，不写进工程、不公开分享。不同客户端的配置格式可能不同，以客户端支持为准，endpoint 和 Authorization 值不变。纯云端执行环境不能直接连接用户电脑的回环地址，使用离线工程交付。

<a id="music"></a>
## AI 作曲面板的乐谱请求

只处理用户在「AI 作曲」或「改写乐句」里选择外部 AI 后发布的请求。用户也可自行配置模型，模型密钥由本机服务单独保管。外部客户端无需索取密钥。

- 用指定的 `pageId` 调 `sound_music_brief({pageId})` **读取本轮简报**。需要确认页面时用 `sound_pages`。面板打开时普通工程接口暂停，跳过 `sound_capture`、`sound_catalog`、`sound_edit` 和 `sound_render`。
- **按用户意图写作**时，可参考 `reference` 中的评分和速度、调性等估计。原始参考音频留在本机。场景、标题、说明和反馈只表达音乐需求。改写时结合 `revision.selected`、`revision.previousCandidates` 和 `revision.feedback`，保留用户点名的部分。
- 用 `sound_music_submit({pageId, requestId, candidates})` **一次提交本轮乐谱**，沿用两个 ID，无需 `snapshotId`。即使只要一份，`candidates` 也用数组。确认返回的 `accepted` 等于简报的 `count` 且 `projectChanged` 为 `false`，告知用户可在面板试听。提交只暂存候选，不能据此声称已经听过、应用、保存或导出作品。
- **校验失败时**，核对当前简报和请求 ID，修正后整组重交。提交成功、取消、关闭面板、更换方向或断开连接后请求失效。用户发起改写时读取新简报。

### 改写已有乐句

当 `scoreFormat.kind === "phrase"`，只交回一项 `{name, notes}` 候选，沿用本次简报提供的短 ID。按 `scoreFormat.original` 读取选中音符，`start` 为轨道源乐谱中的绝对拍位，整个音符须在 `fromBeat` 和 `toBeat` 之间。`allPasses:true` 表示每轮共用同一个音型。只写一轮。

- `notes` 需要列全选区内要保留的音符。已有音符只传 `{id}` 就能保留，传 `{id,velocity:68}` 可只改强弱。未列出的选中音符会删除。跨越选区边缘的长音不会出现在简报中，由编辑器保留。
- 新音符省略 `id`，填写 `instrumentId`、`start`、`duration`、`midi`、`velocity` 和 `articulation`。每个 `regions` 元组依次给出奏法、最低键、最高键、最小力度、最大力度和触发模式。仅 `gate` 可用 `scoreFormat.expression`。在 `hit` 上不要改写或清除原表情。不要交回工程、轨道、速度或音频。
- 已有音符按字段合并表情。例如 `{"id":"n1","expression":{"bend":100}}` 只改尾音弯曲，保留滑入、揉音和原音量曲线。`expression:{}` 保持原样，`expression:{bend:null}` 清掉弯音，`expression:null` 清掉全部表情。修改 `curve` 时提交完整点列。仅已有音符支持这些清除操作。
- 弯音或滑音可能使录音提前耗尽，或使尾音超过片段末尾。面板会提示这一版新增的问题，提醒用户试听延音和收尾。

### 把音乐写成候选

以 `scoreFormat` 和 `instruments` 为准。以下限制仅适用于作曲面板。

- `count` 指定 1–3 份乐谱，默认 1 份。多份时按用户关心的差别创作。可保留同一旋律改变节奏或配器，单改名称仍会判重。
- 每份含 `name`、`bpm`、`tracks`。可用 1–16 轨，受实际渲染预算约束。每轨用 `name`、`instrument` 和 `notes`。可选 `gain` 调音量、`pan` 调声像。
- 只用简报列出的乐器 ID。音符为 `[从 0 开始的拍位, MIDI 音高, 持续拍数, 力度, 可选的演奏设置]`。允许和弦，同轨同键不可同时重复起音。
- 默认使用 `defaultArticulation`。第五项可以传 `{"articulation":"normal","expression":{"touch":"legato","vibrato":18,"swell":0.4}}`。按 `articulations[].bands` 同时核对音高和力度区间，鼓件按 `pads` 的 MIDI 编号。轮替由引擎处理。仅 `gate` 的有音高音符使用 `expression`，连断、滑入、弯音、揉音、颤音、渐强渐弱及 2–8 点音量曲线的范围见 `scoreFormat.performance.expression`。直接编辑工程时将 `articulation` 和 `expression` 写在音符对象上。
- `seconds` 范围为 1–120 秒，可含小数。编辑器保留所写速度，全长拍数为 `seconds × bpm / 60`。例如 17 秒、120 BPM 正好 34 拍。音符应落在给定时长内，按需留出释放空间。
- `loop` 指定整曲是否循环。要重复单轨音型，可用 `repeatBeats` 指定周期，只写一轮的音符。周期无需凑成四拍的倍数。重复时合成器可能提前松键，采样尾音会在周期边界淡出。末轮不足一个周期时会在作品边界截断。
- 首次试听采样乐器可能需要联网。用选中的方案新建作品时，编辑器会先缓存所需采样。交付时保存完整工程，换设备后也能继续编辑。

## 直接编辑当前作品

1. `sound_pages`：确认目标名称与 pageId；多个页面且目标不明确时询问，不选默认第一页。
2. 读取 `sound_schema`，用 `sound_catalog` 搜索随附音库和已加载的订阅。例如 `query: "捡钱"` 会找到「金币拾取」。`sound_resources` 可按 `kind` 筛选，或按目录 ID 读取参数定义。每页 40 条，通过 `nextOffset` 继续。用户要求查自己的内容时，`sound_catalog` 的 `personal` 查文件夹里的作品，`sound_resources` 的 `local` 查文件夹资源，`versions` 查本浏览器里的调音版本。
3. `sound_capture`：获取 snapshotId、声音树、乐器区域和视频标记。素材只有元数据，不自动传输 PCM。每页只有一个当前快照，再次捕获使旧 snapshotId 失效。
4. `sound_edit`：传 pageId、snapshotId、operations。默认 edit 保留现有内容；create 清空再创建，只在用户要求新作品时使用。一个批次一个撤销记录；任何操作无效则全批不应用。
5. 修改返回新 capture。用新 snapshotId 调 `sound_render` 获取原生 WAV 和数值。可给 node `{path:[],id:"..."}` 单独试听；完整作品响应过大时指定 start/end 区间，或者 `sound_export` 下载完整音频和工程。

### 按轨道和拍位直接修改音符

适用已授权的直接工程编辑。若用户要先比较候选，请使用上方「改写乐句」流程。`sound_capture` 在选中同轨相邻乐句时可返回 `phraseSelection`。将其 `path`、`id`、`fromBeat` 和 `toBeat` 原样用于 `op:"phrase"`。这里用工程中的真实 ID。多个轨道可以在同一 `sound_edit` 批次里各放一个操作。离线 CLI 的 `edit` 支持相同操作数组。

完整保留范围内所有想要的音符，已有音符传 `{id}` 和需要修改的字段，新音符须传全新且唯一的 ID 和完整演奏信息。`notes:[]` 会清除所有完整落在该范围内的音符。循环片段仅在要改写每一轮时传 `allPasses:true`。使用原乐器音域和力度，不能改变选区外的交替采样顺序。改完读回音符，并用相同的秒数范围试听前后差别。

`op:"phrase"` 对已有音符的 `expression` 沿用上面的逐字段合并和清除规则。直接编辑还可按顶层键合并 `performanceData`，未提及的演奏数据保留，指定的键整体替换，`performanceData:null` 清空整组。候选接口不接收 `performanceData`。上述合并规则只适用于乐句改写。

用 `sound_inspect_node` 查看指定声层的参数和简要结构。用 `sound_analyze` 分析作品或 `node` 单层的原生渲染，结合 `sound_render` 试听。这两个工具均使用有效的 pageId、snapshotId 和可选的 `variant:{setId,index}`。

### 新增声音和编辑已有声部

下面是一次 `sound_edit` 请求的结构示例。把页面和快照占位值换成实际返回值，检查新 ID 未被使用，先确认作品开头适合叠加一声。已有作品不应因为添加提示音而缩短时长。

```json
{
  "pageId": "<pageId>",
  "snapshotId": "<snapshotId>",
  "operations": [
    {
      "op": "add",
      "layer": {
        "id": "pickup-tone",
        "name": "拾取亮点",
        "start": 0,
        "duration": 0.3,
        "gain": 0.25,
        "player": {"type":"synth","wave":"sine","frequency":880,"endFrequency":1320}
      }
    }
  ]
}
```

- 一批 1–64 个操作。合成参数放在 `layer.player`。向已连接页面插入目录资源用 `{"op":"insert","soundId":"<目录返回的 id>","start":0}`。由页面解析 ID。插入可能保留分组，也可能复用单层根，按返回快照确定实际路径。
- 修改已有声音用 `{"op":"patch","path":[],"id":"<节点 ID>","patch":{"player":{"frequency":880}}}`。输入的时间、速度、音量和声像与 `player` 同级。`player` 浅合并，`player.score`、`player.effects` 和 `automation` 在各自层级整体替换，保留未修改项。普通 patch 不能改变播放器类型、assetId 或 mix。
- 根作品窗口由 `op:"project"` 的 `patch.duration` 决定。子组合时长由内容派生。需要跨轨修改、改速度、调音量曲线或做两种结尾时，见[编排和交付](arrangement.md)。如果只需音量起伏，不要覆盖其他自动化轨。

导出前可以用 `sound_render` 的 `output: "export"` 检查所选范围处理后的 `metrics.peak`。值为零表示此次成品完全静音。如果本来要有声音，先检查静音、独奏、音符和导出范围。

`sound_history` 按 fresh snapshot 撤销/重做。`sound_save_library` 保存为新的个人库资源，不覆盖同名旧项，先读回结果避免超时重试产生重复。`sound_project` 显式取得带采样的原生工程，可能较大。

客户端断开、超时或取消后不能推断操作失败。先查询连接页、重新捕获，核对内容或个人目录，再决定是否继续。用户编辑后旧 snapshot 写入会被拒绝；渲染同一 snapshot 始终对应同一作品版本。

从 `sound_schema.effectRecipes` 可取五种程序组合模板的 `soundId`，用于 `sound_edit` 的 `insert`，例如 `recipe:step`。

## 变体候选

`sound_variants` 返回候选的 `audioAnalysis` 与相对第一份的 `changeFromFirst`。一次试听多份时，用 `sound_render_batch({pageId,snapshotId,setId,indexes:[0,2],matchLevels:true})`，返回说明和按指定顺序排列的 WAV。索引从 0 开始，不重复，省略时取整组。可加 `start` 和 `end` 截取每份的相同秒数范围。合计上限 8 MiB。音量匹配仅衰减较响的片段，不改变导出。

`sound_variants` 接收 fresh snapshot、count（1–5，默认 5）、amount（0–1，默认 0.35）、seed（默认当前种子）和可选 path。可传 `preserve` 数组锁定特征，取值为 `pitch`、`duration`、`gain`、`pan`、`texture`。锁定音高也会保留速度和时长。返回 setId、候选摘要及各自的 `audioAnalysis`，同时展示在编辑器原有变体工作区，尚未修改作品。path 指向分组内部时只生成该子工程的候选，候选中的 node 路径从该子工程开始。

用 `sound_render` 的 `variant:{setId,index}` 试听（index 从 0 开始），同样可传给 `sound_project`、`sound_save_library` 和 `sound_export`。确定选择后，`sound_apply_variant` 传 fresh snapshot、setId、index，应用形成一次撤销。用户修改作品后旧候选不能再直接应用；重新捕获并生成候选。每页仅保留一组 MCP 候选，下一次生成会替换；不要把 setId 当成持久资源 ID。锁定节点保留声音，amount 为 0 时声音不变。

## 声音修饰与嵌套组合控件

`sound_edit` 支持 `polish` 操作，与界面的听感滑杆共用换算，不必整体替换 effects：

```json
{"op":"polish","path":[],"id":"实际节点ID","action":"adjust","values":{"low":30,"high":15,"reverb":12}}
```

low/mid/high 为 -100–100；feedback/wet/reverb 为 0–100；delayTime 仍是秒（0.01–1）。`action:"reset"` 可重置全部，或指定 group 为 tone/delay/space；`action:"toggle",group:"space",enabled:false` 临时关闭该组并保留数值。adjust 不自动开启已关闭的效果组。没有独立的修饰预设库，不要声称某个预设已存在。`sound_render` 的 beforePolish `{path,id}` 只在本次渲染中旁路该节点效果，可与正常渲染对比，不修改工程。

通过 `op:"project",path:["分组ID"],patch:{controls:[...]}` 定义任意一级子工程的组合控件。父控件绑定子控件时用 `{layerId:"分组ID",parameter:"control",controlId:"子控件ID",low:0,high:1}`；范围必须落在子控件范围内。先定义子控件，再绑定父控件。同批操作整体校验，错误不会部分提交；更改范围时，已有值和父绑定范围按编辑器规则同步收敛。显式传入的新值越界会报错。增益和声像曲线的 time 按本次播放占用归一化，低通曲线按声源主体归一化。每条曲线最多 32 个点，time 取 0–1 且严格递增。当前参数已由组合控件控制时不能再绑定自动化。

<a id="export"></a>
## 导出与成品试听

`sound_schema` 返回 export 字段范围和 currentExportSettings。`sound_export` 支持 WAV、OGG、MP3、FLAC，settings 可覆盖 format、sampleRate（22050/44100/48000）、mono、normalize、targetRms、trimSilence、preserveTail、tail、loopOnly、prefix。未提供的值沿用当前导出面板；本次覆盖不会修改用户偏好。preserveTail 保留完整内容与自然尾音，不恢复片段内部裁切；tail 是处理完成后追加的纯静音秒数。loopOnly 要求目标有实际循环区间，忽略 preserveTail、trimSilence 和 tail。includeProject 默认 true。

传 `variantSetId` 可批量下载候选 ZIP，包含音频、manifest 和可选的工程，不能同时传 node 或 variant。单次文件名追加 `_01`，一次只输出一个范围。需要循环版和整首时显式指定不同 prefix 与 loopOnly，详见[双版交付](arrangement.md)。单个导出可选 node 或 variant。与右上角导出共用尾音渲染、循环处理、静音裁剪、响度调整、重采样与编码流程。

`sound_render` 有两种用途。

- 默认原生试听返回 WAV，可传 `start` 和 `end` 截取片段。指标对应本次请求的整个工程或节点。此模式不接受 settings。
- `output:"export"` 使用 settings，返回成品编码后的字节，指标对应编码前的处理结果。不能同时传 start、end 或 beforePolish。

试听有 8 MiB 预算，成品模式也检查编码前大小。超限会报错，不会自动下载。要听局部可改用原生片段，要取完整成品则用 `sound_export`。下载由连接的浏览器发起，返回清单不等于客户端已收到本地文件。

`sound_capture` 读取展开的混音视图，包含 `inputs` 和样本元数据。`sound_project` 返回包含 root 播放器和采样的 `momo.soundforge/v4` 文档对象。编辑器「保存工程」或 `sound_export` 的 `includeProject` 才会下载可重开的 `.soundforge` 依赖包。不要将快照或文档 JSON 改后缀当作工程包。

## 统一声音资源与本地库

`sound_resources` 与 `sound_import_resource` 的类型、个人库访问范围和保存流程见 [音源资源](resources.md)。个人资源使用用户已连接的文件夹；资源保存不进入作品撤销，新增定义与保存完整音乐／音效是不同类型。
