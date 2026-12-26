# Create sounds with your own AI

[简体中文](ai-authoring.md) · [User guide](user-guide.en.md) · [Sound resources](sound-resources.en.md) · [Skill instructions](../skills/momo-sound-forge/SKILL.md)

Momo Sound Forge provides the audio engine, library, authoring skill and a local connection service. For AI composition, you can configure a model or use an external AI client. To try two four-bar ideas without connecting AI, choose [Local sketches A / B](user-guide.en.md#mood).

Open **Sound check** for a level-matched comparison. Connected clients can inspect a single layer with `sound_inspect_node`, measure a render with `sound_analyze` and audition selected variations with `sound_render_batch`. The [offline CLI](../skills/momo-sound-forge/references/offline.md) includes five layered effect recipes, WAV/OGG/MP3/FLAC export and a batch ZIP with editable projects and a comparison report.

## Choose a workflow

| Goal | Where to start | Result |
| --- | --- | --- |
| Compose music for a scene | **Write by mood → Choose a reference or skip → [AI composer](#compose)** | One to three original scores to audition. Choose one to create a project with editable tracks. |
| Edit an open project | Open **AI tools** and connect the page | Undoable changes, previews, candidates and browser downloads |
| Share a list of available sounds | **AI tools → Export sound catalog** | `sound-catalog.json` with IDs, names and descriptions from bundled sounds and loaded subscriptions. It contains no playable audio. |
| Work with local files | Extract the skill and run its CLI with Node.js 22+ | Editable `.soundforge` projects, `.sfresource` packages, four audio formats and batch ZIPs without opening the editor |
| Deliver two versions of a piece | Set a loop region in the editor, then choose **Export… → Export both (ZIP)** | Two audio files in one archive. MCP can export the versions separately. See [delivery](#delivery). |

## Connect an editor page

Choose **AI tools → Download skill ZIP** and extract the kit. It includes the scripts, engine and dependencies. On the computer running your browser, use Node.js 22+ to run the command shown in the editor from the extracted `momo-sound-forge/` directory. This example uses the default local development origin.

```sh
node scripts/server.mjs --port 8799 --allow-origin http://127.0.0.1:5180
```

Use the editor's scheme, host and port as `--allow-origin`. Omit paths and project identifiers. For the hosted editor, use `https://breezymomo.github.io`. Repeat the option for additional origins. The browser treats `localhost` and `127.0.0.1` separately. The service listens on the local loopback address. Cloud-only clients can work with files when they cannot reach the local service.

Choose **Connect this page** in **AI tools** or **Connect local service** in **AI composer**. Closing AI tools keeps the page connected. Reconnect after reloading or disconnecting. To use your own model, continue to [composition](#compose).

**For an external AI client**, put the `momo-sound-forge` folder in the client's skills directory and reload the skill. Browsers with directory access can also use **Choose skills directory and install…**. The installer backs up changed files. You can use **Copy instructions** to have the client start the service. Add the displayed **MCP configuration** to a client supporting Streamable HTTP with custom headers and refresh its tools. The configuration includes service credentials. Share it only with trusted clients and copy a fresh configuration after restarting the service.

<a id="compose"></a>
## Compose music for a scene

1. In **Write by mood**, describe the scene or choose a mood. Listen to the suggestions and choose **Use as reference** or **Skip references**. Open **AI composer** and connect the local service.
2. Enter a duration of 1–120 seconds, including decimals, and choose **Loop** or **Natural ending**. **Takes** defaults to 1 and goes up to 3. To compare different arrangements, try “Use the same melody with different rhythms and instruments.” Choose one of the methods below.
3. Click a take to listen. Select A and try a revision such as “Keep the first two bars and thin out the bass.” Use **Previous takes** to compare. Choose **Create music from A** when ready. Closing the panel or changing direction clears the temporary takes and leaves your original project intact.

Each score supports 1–16 tracks using the instruments available for that request. Sampled instruments may need a download on first use. The editor preserves the written tempo and displays a bar line every four beats. Long pieces, many layers or complex synthesis can reach the rendering limit.

Try “Legato violin with gentle vibrato on held notes. Soften the second phrase and add light drums.” The AI can choose articulations, velocities and drum pads from bundled instruments. Regions with alternate recordings rotate automatically based on the seed and note order. A notice on the take flags notes that would outlast the sample.

After creating the project, double-click a phrase, select a sustaining note and expand **Note expression** in its properties. Choose **Legato** or **Staccato**, then try **Slide in** and **Vibrato**. Compare **Hear plain** and **Hear expression**. Expand **Fine-tune expression** to adjust pitch, modulation or a relative volume curve with 2–8 points. **Reset expression** keeps the instrument, articulation and velocity intact. Fixed-pitch and one-shot voices retain their own playback. Switching back to a sustaining voice restores the stored expression.

**Set up your model.** The local service sends its built-in composition instructions and the current brief to the model. It does not automatically read skills installed in your AI client. Enter a Chat Completions-compatible base URL, model name and API key. Remote services require HTTPS and often use a URL ending in `/v1`. Loopback services can use HTTP and an empty key. **Test and use** sends a short request to the model. Once the test succeeds, click **Compose music**. Both testing and generation may incur charges. The local service keeps your key in memory for this page connection. Clearing or replacing the settings or disconnecting removes it.

**External client.** Choose **Use external AI (MCP)** and copy the instructions to your configured client. No model key is required in the editor. While the page is waiting, the client reads the brief with `sound_music_brief({pageId})`, follows `scoreFormat` and sends the number of takes specified by `count` in one call to `sound_music_submit({pageId, requestId, candidates})`. Closing the panel, cancelling, changing direction or disconnecting invalidates the request. See the [composition tool reference](../skills/momo-sound-forge/references/live-editor.md#music).

**What gets shared?** Your selected model or external client receives the scene, mood, duration, number of takes, playback choice, sound preferences, instructions, language, score format and available instrument IDs, names, types, pitch ranges, articulations, drum pads, velocity ranges and round-robin indicators. When you choose a reference, the brief includes listener tags, ratings and available local estimates such as tempo, onset density and tonal center. Ratings still work if analysis fails. A revision adds the selected letter, all scores from that round and your feedback. The brief excludes reference audio, the open project and model credentials. Your API key authenticates requests to the model service you chose.

## Three requests to try

These examples use an external client to edit a project. Close the composition panel, confirm the project name, origin and pageId with `sound_pages`, then read `sound_schema` and `sound_capture`. The editor pauses normal project reads and edits while the composition panel is open.

> Find a coin pickup sound I can audition. Leave the current project unchanged.

The client can search `sound_catalog` for “pick up money” and pass the returned ID to `sound_resources` to inspect **Coin Pickup**. Search results describe the sounds and their controls. To hear a candidate, click its library card or run the file example below.

> Turn down the guitar a little. Keep its dynamics and the other parts intact. Give me four bars before and after the edit.

Check the track and its macro bindings first. For an automated track, scale all gain points by the same factor, keeping silent points, timing and other curves intact. Render the original excerpt before sending the `sound_edit` batch, then use the returned snapshot to render the same interval. A valid batch takes one undo step. Manual edits invalidate old snapshots for writes.

> Use the available instruments to write bright village music at 120 BPM. I need a 16-bar loop and a natural ending for a 35-second full version. Keep melody and accompaniment separate and save an editable project.

Check the instrument ranges, velocities and articulations. Notes use beats. Track positions and the project window use seconds. At four beats per bar, the main section lasts 32 seconds. For a loop starting at zero with a 0.25-second crossfade, the selected region ends at 32.25 seconds. Listen across the seam and check the ending separately. See the [arrangement reference](../skills/momo-sound-forge/references/arrangement.md) for timing and parameters.

<a id="delivery"></a>
## Preview and deliver

| Tool | Behavior and limits |
| --- | --- |
| `sound_render` | Returns a native WAV by default. Use `node` to isolate a layer or `start` and `end` for an excerpt in seconds. Native metrics cover the entire requested project or node. |
| `sound_render` with `output:"export"` | Returns the processed and encoded file with metrics measured before encoding. Omit excerpt bounds and `beforePolish`. The 8 MiB preview limit can reject a request. Try a short native excerpt or explicitly download the export. |
| `sound_export` | Downloads WAV, OGG, MP3 or FLAC in the connected browser. An editable project is included by default. Use `includeProject:false` for audio alone. Overrides apply only to this call. |
| `sound_variants` | Generates 1–5 seeded candidates, optionally for a nested group. Use `preserve` to keep pitch, duration, gain, pan or texture. Audition them before using `sound_apply_variant`. Pass `variantSetId` to `sound_export` to download a candidate ZIP with audio, a manifest and optional projects. |
| `sound_render_batch` | Pass `setId` and optional zero-based `indexes` to audition candidates in that order. Set `matchLevels:true` for RMS matching. The combined WAV limit is 8 MiB. |

For both versions via MCP, call `sound_export` twice from the same snapshot. Set `settings.loopOnly` to `true` and `false` respectively and use different `prefix` values. Individual MCP downloads append `_01`. To create the `_loop` and `_full` files together, use **Export both (ZIP)** in the editor or `bothRanges:true` in an offline `batch` plan. Loop export requires a project loop region and ignores tail preservation, silence trimming and appended silence. See [export settings](user-guide.en.md#export).

Select adjacent blocks on one track and choose [Revise phrase](user-guide.en.md#phrases) to request a take from a configured model or external AI. The brief contains selected notes, tempo, instrument names, playing ranges, instructions and format. When `scoreFormat.kind === "phrase"`, return one `{name, notes}` candidate. Only **Apply selected take** commits it. For direct editing, use `phraseSelection` from `sound_capture` with a `phrase` operation in `sound_edit`. See the [live tool reference](../skills/momo-sound-forge/references/live-editor.md).

## Try the offline kit

Run these commands from the extracted `momo-sound-forge/` directory. Use fresh output names each time. Check the ID in the search results before fetching the sound and rendering a preview.

```sh
node scripts/cli.mjs catalog --query "pick up money"
node scripts/cli.mjs fetch-resource --id bundled:sc-coin-pickup --out coin.sfresource
node scripts/cli.mjs resource-render --input coin.sfresource --out coin.wav
```

To create a two-note confirmation from scratch, use the bundled [confirmation.json](../skills/momo-sound-forge/assets/confirmation.json). The two tones are separate layers, with the second entering 0.12 seconds after the first.

```sh
node scripts/cli.mjs new --name Confirm --out blank.soundforge
node scripts/cli.mjs edit --input blank.soundforge --operations assets/confirmation.json --out confirm.soundforge
node scripts/cli.mjs inspect --input confirm.soundforge
node scripts/cli.mjs validate --input confirm.soundforge
node scripts/cli.mjs render --input confirm.soundforge --out confirm.wav
```

Expect a half-second project with two layers and a WAV. For existing work, start with `inspect`. It reads the mix structure, node IDs, scores, automation and sample metadata without PCM. Supply the original project package as the input to `edit` and write a new file. A successful `validate` checks the project structure. Review `instrumentIssues` and listen as well. CLI `render` produces the native full-work WAV and does not extract the loop.

The [offline reference](../skills/momo-sound-forge/references/offline.md) covers multisampled instruments, WAV import and 31 original A/B lesson pairs. Recorded instruments may need network access to gather dependencies the first time.

## Resources, privacy and troubleshooting

- **Missing sounds.** Check that subscriptions are enabled and loaded. The default search includes the bundled library and loaded subscriptions. When you request personal content, `sound_resources` uses `versions` for **My versions** in the browser and `local` for the connected folder. Project undo does not remove saved library entries.
- **No connected page.** Check the service, allowed origin, port and page connection. The browser may request local network access. Reload the skill and restart its service after updating the kit.
- **Stale snapshot or timeout.** Read the project and relevant catalog again before retrying. Check whether the change already happened to avoid duplicate inserts or saves. A batch accepts up to 64 operations.
- **Data shared.** Your client can receive requested project details, rendered audio or documents with samples. Share only what is needed. Video references supply timing and markers, without scene interpretation. External search sends query terms to Freesound without uploading the project.
- **Licensing.** Automated online discovery is limited to Freesound CC0 candidates. Importing a candidate downloads an MP3 preview. Obtain originals at the source and import them separately. **Export sample credits** lists recorded provenance and quality. See [source selection](../skills/momo-sound-forge/references/sources.md) for other providers.

For a source checkout, install the repository dependencies first. Run `npm run ai:build` to create `public/ai/momo-sound-forge.zip`. For development, use `npm run ai:serve -- --allow-origin http://127.0.0.1:5180`. The build adds the CLI and service scripts to the files from `skills/momo-sound-forge/`.
