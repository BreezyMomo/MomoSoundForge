# 内置资源维护流程

音库独立维护并发布到 `audio.breezymomo.com`。主仓库提供编辑器框架、通用资源协议以及加载与校验逻辑。用户按需订阅目录。

整理或替换乐器时，先读 [乐器整理与替换规则](instrument-library-rules.md)；完整乐器组织、VCSL 对应项核查、旧条目移除、多语言和音符边界验收均以该规则为准。当前发布结果见 [管弦乐器交接](handoff-orchestra-complete.md)。

## 编辑器与音库

- [BreezyMomo/MomoSoundForge](https://github.com/BreezyMomo/MomoSoundForge)：编辑器代码、资源协议、工程格式、用户个人库和远程目录加载器。
- [主音库](https://audio.breezymomo.com/index.json)和[补充音库示例](https://audio.breezymomo.com/MomoSoundForge-assets-vcsl-harp-sax/index.json)提供完整自描述目录、资源图、音频依赖、来源与授权。

资源包使用 `momo.remote-sound-library/v1`。目录中的 `libraryId` 是身份，`entries` 描述可用资源，`audio` 列出每个完整音频依赖及校验值。URL 只是部署地址，不是资源身份；每个音库都可以独立迁移、缓存、停用和更新。

主仓库不保存 `samples/`、`sound-assets.lock.json`、`src/data/builtin-catalog.json`、资源映射或生成音频。用户在应用中下载资源后，个人库会保存完整依赖，工程分享仍然可离线打开。

## 新增或替换音源

1. 在音库制作环境选择并核实来源、授权、映射和转换参数。
2. 生成一个新的自描述音库目录，给资源和音频固定内容 ID、大小与 SHA-256；不要覆盖已发布附件，不使用 `latest`。
3. 在隔离环境验证资源协议、完整依赖、空缓存恢复和浏览器试听。
4. 发布新的版本目录到 `audio.breezymomo.com`，并确认目录和所有依赖可通过 HTTPS/CORS 读取。
5. 提供可供用户订阅的目录 URL。
6. 发布后检查真实站点的目录加载、资源试听、下载到个人库、工程保存、重开和导出。

音频或映射变化时，先发布并验证新音库，再提供订阅地址。

## 本地验证

```sh
npm test
npm run build
```

随后使用真实浏览器打开构建站点，确认远程音库按需加载。禁用音库服务后，已下载到个人库的资源和已保存工程应仍可离线使用。

不要自动提交、推送或发布。提交前检查 `git status --short` 和暂存区，确保没有重新产生 `samples/`、资源锁文件、manifest 副本或大型音频。
