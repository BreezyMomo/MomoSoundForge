# Create sounds with your AI client

[简体中文](ai-authoring.md) · [User guide](user-guide.en.md) · [Sound resources](sound-resources.en.md) · [Skill instructions](../skills/momo-sound-forge/SKILL.md)

Momo Sound Forge provides the audio engine, library, authoring skill and a local connection service. Your AI client supplies the model. The editor does not ask for a model API key.

## Choose a workflow

| Goal | Where to start | Result |
| --- | --- | --- |
| Edit an open project | Open **AI tools** and connect the page | Undoable changes, previews, candidates and browser downloads |
| Share a list of available sounds | **AI tools → Export sound catalog** | `sound-catalog.json` with IDs, names and descriptions from bundled sounds and loaded subscriptions. It contains no playable audio. |
| Work with local files | Extract the skill and run its CLI with Node.js 22+ | Editable `.soundforge` projects, `.sfresource` packages or native WAV files without opening the editor |
| Deliver two versions of a piece | Set a loop region in the editor, then choose **Export… → Export both (ZIP)** | Two audio files in one archive. MCP can export the versions separately. See [delivery](#delivery). |

## Connect an editor page

1. Open the target project and choose **AI tools → Download skill ZIP**. Extract the `momo-sound-forge` folder into your client's skills directory and reload the skill. Browsers with directory access can also use **Choose skills directory and install…**. The installer backs up changed files.
2. Choose **Copy instructions** and send them to the AI. The local service requires Node.js 22+ on the computer running the browser. The kit includes the scripts, engine and dependencies. No source checkout or npm install is required.
3. Once the service is up, click **Connect this page**. Add the displayed **MCP configuration** to a client supporting Streamable HTTP with custom headers. Refresh its tools. The configuration includes credentials for this service session. Keep it out of public repositories, screenshots and projects.
4. Have the client call `sound_pages` to confirm the project name, origin and pageId, then read `sound_schema` and `sound_capture`. Check the origin if several pages have the same name. Closing the panel keeps the page connected. Reconnect after a reload or disconnect. Copy a fresh MCP configuration after restarting the service.

For a manual start, run the following in the extracted `momo-sound-forge/` directory. This example uses the default local development origin.

```sh
node scripts/server.mjs --port 8799 --allow-origin http://127.0.0.1:5180
```

Use the editor's scheme, host and port as `--allow-origin`. Omit paths and project identifiers. For the hosted editor, use `https://breezymomo.github.io`. Repeat the option for additional origins. The browser treats `localhost` and `127.0.0.1` separately. The service listens on the local loopback address. Cloud-only clients can work with files when they cannot reach the local service.

## Three requests to try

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
| `sound_variants` | Generates 1–5 seeded candidates, optionally for a nested group. Audition them before using `sound_apply_variant`. Pass `variantSetId` to `sound_export` to download a candidate ZIP with audio, a manifest and optional projects. |

For both versions via MCP, call `sound_export` twice from the same snapshot. Set `settings.loopOnly` to `true` and `false` respectively and use different `prefix` values. Individual MCP downloads append `_01`. The editor's **Export both (ZIP)** action creates the `_loop` and `_full` files together. Loop export requires a project loop region and ignores tail preservation, silence trimming and appended silence. See [export settings](user-guide.en.md#export).

Phrase selection, Focus and linked work-tempo adjustments are editor controls. The client edits actual notes with their existing instrument mappings. See the [live tool reference](../skills/momo-sound-forge/references/live-editor.md) for batches, nested macros, before-and-after processing and file formats.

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
