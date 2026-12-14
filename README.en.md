# Momo Sound Forge

<!-- doc-language -->
[简体中文](README.md) · [English](README.en.md)
<!-- /doc-language -->

Make game sound effects and music in your browser. Search for “pick up money” to find a sound you can adjust right away. For music, describe how the player should feel, listen to a few references and choose an original sketch to edit on the timeline.

**[Open the editor](https://breezymomo.github.io/MomoSoundForge/) · [User guide](docs/user-guide.en.md) · [Sound resources](docs/sound-resources.en.md) · [AI authoring](docs/ai-authoring.en.md) · [Development and deployment](docs/development.md)**

![Six instrument tracks in Focus view, with phrases selected across tracks](docs/images/workspace.en.png)

The screenshot shows a six-track example in Focus view. Durations depend on the project. The live site runs the last deployed build. To try the current source, [run it locally](#local).

On your first visit, choose a starting point under **Start creating** in the center of the editor. Next time, the editor tries to resume your last local draft. Use **My projects** in the toolbar to switch projects or **New project** to see the starting points again.

## Make a sound for your game

1. Choose **Make a sound**, search for “pick up money” and audition **Coin Pickup**.
2. In the library, choose **Adjust** and change one control. Compare **Play original** and **Play adjusted**. Try **Play 3 hits** to hear how repeated pickups will sound. The exported file contains one hit.
3. Choose **Export WAV** to download the adjusted sound. To layer it with another sound, choose **Add to work**, then drag the clip to set its timing and adjust its volume.

Try **New project → Falling crate** to hear how the landing surface and impact strength affect a sound. Use the controls above the timeline to change the surface, adjust the impact and add metal pieces. Open **Crate variations** to audition and export a set of landings.

[Sound effects and variations](docs/user-guide.en.md#sfx) · [Import samples, create sources and save personal versions](docs/sound-resources.en.md)

## Write music that loops

1. Click **Write by mood** and enter “Back in the village, the player finally feels safe” or choose **Calm**. The editor suggests three matching reference clips.
2. Listen to the clips and click **Use as reference**. For more choices, click **More references** or open **Music emotion map**. If you’re offline, choose **Skip references**.
3. Try **Local sketches A / B** for two four-bar loops. A leaves more space and B has a busier rhythm. Listener ratings guide their tempo and tone brightness.
4. To write a new score for the scene, choose **AI composer** and describe the length and feel you want. [Connect your model or MCP client](docs/ai-authoring.en.md#compose) to create one take by default, or compare two or three and refine your favorite.
5. Choose a take and click its create button, such as **Create music from A**. Edit individual notes and instruments in the new project. Your previous project stays intact.

Changing the reference keeps your chosen mood. AI composer estimates rhythm, tone and dynamics on your device. Reference audio stays out of model requests and projects.

You can also use **Village at night** to practice [expanding four bars to eight](docs/user-guide.en.md#music), or start from scratch. Set the loop region yourself when using the template.

| Goal | What to do |
| --- | --- |
| Write the first phrase | In **Phrases**, double-click an empty slot. Click the highlighted grid to add a note. The clip extends only when needed after an edit. On a single track, use **Notes** to open the grid. |
| Repeat a melody and its backing together | Choose 1, 2 or 4 bars. Ctrl / ⌘-click across tracks or Shift-click a range on one track. Choose **Repeat next**, or Ctrl / ⌘-drag to copy. Dragging normally moves the selection, keeping each part on its track with its original spacing. |
| Turn down a guitar while keeping its dynamics | Use the volume slider on a regular track. On a track with volume automation, open the curve control, choose **Lower 10%** and apply. All points scale together and silent points stay silent. |
| Compare instruments | Preview the same phrase with **Track only** and **In the mix** before applying a replacement. |
| See more of the arrangement | Choose **Focus** to hide other panels temporarily. Esc restores the layout. Switch to **Tracks** to move whole clips or drag an edge to trim the playback range without changing pitch. |

[Write by mood](docs/user-guide.en.md#mood) · [Phrase editing](docs/user-guide.en.md#phrases) · [Tracks and groups](docs/user-guide.en.md#tracks) · [Instruments and notes (Chinese)](docs/instruments.md) · [Video markers](docs/user-guide.en.md#video)

## Listen, export and back up

After you set a loop region, the playback bar shows the length of **Loop** and **Full**. Use **Play seam** to hear the transition back to the first beat. **Export…** opens with your current version selected. Switching versions in the dialog also updates the playback bar.

For example, 16 four-beat bars at 120 BPM last 32 seconds. A 0.25-second crossfade needs a 32.25-second selection for an exact 32-second cycle. Set the work duration to 35 seconds to leave room for an ending. Tail and silence settings can change the final duration of the full version.

| What you need | What to choose |
| --- | --- |
| Audio for the game | **Export…** offers WAV, OGG, MP3 and FLAC. With a loop region, individual files use `_loop` or `_full`. |
| Two versions of the same work | **Export both (ZIP)** contains just the two audio files. The loop skips silence trimming, tail preservation and appended silence. Variation ZIPs are for different candidates. |
| An editable backup | **Save project** downloads a `.soundforge` file including its dependencies. Export a `.sfresource` package to reuse a single resource. |

Synthesis, mixing and export run locally. Bundled synth sounds work offline once the editor is cached. Recorded instruments may require a connection on first use. Drafts, favorites and **My versions** belong to this browser and site. Back up before switching hosts or ports. Back up your folder library separately.

[Loops and seams](docs/user-guide.en.md#loop) · [Export settings](docs/user-guide.en.md#export) · [Save and reopen](docs/user-guide.en.md#start)

## Work with your AI client

Download the authoring skill from **AI tools**. Connect the editor page to let your own AI client search the available library, edit notes and layers, generate variations, render previews and export files. The editor does not include a chat model. Try a request like this one.

> Use the available instruments to write bright, flowing village music. Keep the melody and accompaniment on separate tracks, give the main section a clean loop and write a natural ending. Let me hear it first.

For offline work, open the extracted `momo-sound-forge/` directory. Node.js 22+ can search the bundled sounds, create projects and render native WAV files without installing npm dependencies. Live editing requires the local service and an MCP client supporting Streamable HTTP with request headers.

[Setup, connection and troubleshooting](docs/ai-authoring.en.md) · [Skill source](skills/momo-sound-forge/SKILL.md) · [Offline commands](skills/momo-sound-forge/references/offline.md)

<a id="local"></a>
## Local development and deployment

Use Node.js 22 or later. The pinned MomoWorkbench package ships in `vendor/`. No sibling repository is required.

```sh
npm ci
npm run dev
```

Open the URL printed in the terminal, normally `http://127.0.0.1:5180/`. On Windows you can also run `start.bat`.

```sh
npm test
npm run build
npm run preview
```

Serve the entire `dist/` folder over HTTP or HTTPS. Development and production builds package the skill automatically. Use `npm run ai:build` to build just the kit. GitHub Actions tests, builds and deploys on pushes to `main`. Generated site files and the skill ZIP stay out of Git.

Music references use [Cowen et al.’s emotion map](https://doi.org/10.1073/pnas.1910704117). The reference page lists the map and track sources. The deployed site loads the [separately hosted reference library](https://github.com/BreezyMomo/MomoSoundForge-assets-emotion-map) from a [pinned release](https://github.com/BreezyMomo/MomoSoundForge-assets-emotion-map/releases/tag/cowen-2020-v1). For a local build, set `VITE_EMOTION_MAP_BASE` to a CORS-enabled resource directory or run `npm run emotion-map:import -- "<extracted Berkeley-Music-Emotion-Map folder>"` before starting or building.

## Further reading

- **Creation** · [User guide](docs/user-guide.en.md) · [Flute example](examples/instruments/flute/) · [Local libraries](docs/sound-resources.en.md) · [SuperCollider](docs/supercollider.md)
- **Engineering** · [Product goals](docs/product-vision.md) · [Development](docs/development.md) · [Resource handoff](docs/handoff-sound-resources.md) · [Immutable resource architecture](docs/immutable-resource-architecture.md)
- **Library maintenance** · [Catalog protocol](docs/remote-sound-libraries.md) · [Library handoff](docs/handoff-multi-libraries.md) · [Instrument rules](docs/instrument-library-rules.md) · [Built-in resources](docs/builtin-resource-maintenance.md) · [Audio hosting](docs/github-audio-pages.md)

The editor also supports multiple voices, nested groups, automation, seeded variations, video reference and custom layouts. Switch themes under **Appearance**. Professional mode remains a future direction. Real-time MIDI input, VST hosting and speech generation are unavailable.

Libraries provide their own source and license records. Imported material retains its original license. See [third-party notices](THIRD_PARTY_NOTICES.md) for component and encoder details. When [reporting a problem](https://github.com/BreezyMomo/MomoSoundForge/issues), include the steps, browser version and a shareable screenshot or minimal project.
