# Momo Sound Forge

<!-- doc-language -->
[简体中文](README.md) · [English](README.en.md)
<!-- /doc-language -->

Create game sound effects and short melodies in your browser: choose sounds, layer tracks, edit notes and export audio for your game. Start with audible presets and editable examples, then refine the details as you learn.

**[Use online (GitHub Pages)](https://breezymomo.github.io/MomoSoundForge/) · [User guide](docs/user-guide.en.md) · [Instruments and notes (Chinese)](docs/instruments.md) · [Development and deployment](docs/development.md)**

Synthesis, mixing and export run on your device. Synthesized sounds work offline after the editor is cached. Adding a recorded instrument to a project downloads its recordings for offline use. Drafts and **My versions** stay in this browser. Download a project or resource package with its dependencies to take it to another device.

![Momo Sound Forge: sound library, note tracks and layer inspector](docs/images/workspace.png)

> Find sounds on the left, write notes inside instrument tracks in the center, and fine-tune the selected note or layer on the right.

## What you can create

- **Game effects:** confirm, deny, pickup, impact, laser, charge, whoosh and explosion presets, plus recorded impacts, liquids, cloth and other sounds.
- **Remote sound libraries:** official and supplemental libraries carry complete definitions, audio dependencies, provenance and licenses. Resources load on demand with search, audition, favorites and source filtering.
- **Instrument parts:** piano, strings, woodwinds, brass and percussion. Edit pitch, beat timing and velocity, with sample mappings for ranges, dynamics and articulations.
- **Multitrack arrangement:** move selected tracks together, resize, crop non-destructively, fade, mute and solo. Double-click an instrument clip to unfold its beat grid on the track and align notes with other parts.
- **Compositions and reuse:** groups, nested projects, editable examples, a local library and macro controls that adjust several parameters together.
- **Sound processing:** tone, echo and ambience, plus gain, pan and low-pass automation. Compare before and after processing.
- **Variations and loops:** five repeatable seeded variations, layer locks, loop regions, crossfades and seam auditioning.
- **Video reference:** import local video, navigate frames and add markers for synchronized sound design.
- **Custom workspaces:** dock panels, save layouts, switch themes and UI language, and use arrangement or note-editing layouts.
- **Delivery and backup:** WAV, OGG, MP3, FLAC, variation ZIPs and editable `.soundforge` projects containing their samples.

SoundForge registers its own Sound night · Violet & cyan theme with Workbench: a near-black workspace, muted violet panels and primary actions, and cyan adjustment controls. New installations use it by default; existing appearance preferences are preserved. Select it from Appearance in the header, alongside the original seven shared themes. The product supplies palette data and translations while Workbench continues to own component structure and interaction. Theme changes repaint waveforms without regenerating or changing the audio.

## First use

1. Choose **Make a sound effect** on the home page to enter the sound library. Search for “pick up money” and click **Coin Pickup** to hear it. To try the falling crate, choose **Edit crate example** on the home page.
2. Choose **Adjust** to change the sound. You can audition another sound and return to the same settings. Choose **Export WAV** to download the clip with its tail, or **Save as my version** to keep the synth settings for a later visit.
3. Choose **Add to work** when you want to layer or arrange sounds. Drag a clip to change when it plays. To write a melody, double-click an instrument clip, click an empty grid cell and drag the note against the backing track.
4. Click **Play project** for the whole arrangement or the track’s play button for one layer.
5. **Save project** keeps editable content and samples. **Export…** produces audio for your game.

Open **Manage resources → Create or import** to create a sound source or instrument, or import a file. Use **New project** to begin with silence or an audio file. See [Sound resources and local libraries](docs/sound-resources.en.md).

## Common controls

- **Ctrl / Cmd-click** toggles selection; **Shift-click** selects a range of sibling tracks.
- **Click a clip** to select only that layer. **Click empty track space or press Esc** to clear selection. During a drag, Esc cancels the gesture instead.
- Drag a selected clip to move the set. Tracks stop together at the work boundary and preserve their spacing. **Shift-drag** bypasses snapping.
- Choose **Notes** or double-click an instrument clip to open the beat grid. Click a note to audition it, drag it to move, or press Delete to remove it.
- **Ctrl / Cmd + Z** undoes, **Ctrl / Cmd + Shift + Z** redoes, and **Ctrl / Cmd + S** saves the project.

Resizing clip edges changes both speed and pitch. Beat timing depends on BPM: at 120 BPM, one beat lasts 0.5 seconds. See the [user guide](docs/user-guide.en.md) for detailed workflows and limits.

## Note editing and export feedback

Select a note in the grid to edit its pitch, position, strength and articulation. Notes outside instrument coverage keep their positions and offer an audible correction. Use **Edit instrument** to change mappings.

Export defaults to the work range. Full content and natural tails can be retained separately from appended pure silence. The dialog calculates the output waveform and duration breakdown; trimming does not remove the final padding.

## AI authoring

Open **AI tools** to install the skill, connect the current page to its local service and give the MCP configuration to your AI client. Ask it to find a coin pickup sound, or run `node scripts/cli.mjs catalog --query "pick up money"` in the extracted kit while offline. The kit requires Node.js 22+. Live connections use Streamable HTTP with headers.

MCP supports seeded variant candidates in the existing workspace, audition/apply/undo, intuitive polish controls and before/after rendering, nested macro definitions and bindings, and WAV/OGG/MP3/FLAC export with the same settings and batch ZIP pipeline as the export panel. Per-call export settings preserve user preferences. Manual edits invalidate old candidate writes. Offline CLI rendering remains native WAV only.

The skill covers native editable sound design, melody-design knowledge and 31 original A/B lesson pairs, real instrument mappings, and sample discovery. AI edits are atomic and undoable; stale snapshots cannot overwrite manual edits. Native CLI and editor rendering use the same engine. Freesound search currently supports CC0 metadata and explicitly requested MP3 **previews**; originals are imported separately. Provenance and quality remain in the project and appear in sample properties. Other source providers are documented workflows, not automated adapters.

Run `npm run ai:build` to build the portable skill ZIP, or `npm run ai:serve -- --allow-origin http://127.0.0.1:5180` for development. Development and production builds generate the ZIP automatically. Full setup, boundaries and privacy details: [AI authoring guide (Chinese)](docs/ai-authoring.md).

## Documentation and examples

- [Current development handoff](docs/handoff-sound-resources.md) (Chinese): agreed resource design, branch, code entry points, verification and remaining work.
- [User guide](docs/user-guide.en.md): library, timeline, groups, processing, saving and video reference.
- [Instruments and notes (Chinese)](docs/instruments.md): sample ranges, velocity layers, articulations, note JSON and portable instrument packages.
- [Instrument library rules (Chinese)](docs/instrument-library-rules.md): complete definitions, verified replacements, bilingual names, mapping checks and publishing; required reading for AI maintainers.
- [Flute example](examples/instruments/flute/): editable project, instrument package and note data.
- [Development and deployment](docs/development.md): local setup, remote library configuration, checks and GitHub Pages.
- [Product goals (Chinese)](docs/product-vision.md): design direction for developers without audio expertise.

Multivoice note editing is available. Realtime MIDI input, VST hosting, speech generation and online AI generation are not implemented. A professional mode is a future direction. Instrument range, articulations and sustain depend on the available recordings.

## Local development and deployment

Requires Node.js 22 or later.

```sh
npm ci
npm run dev
```

Open the printed URL, normally `http://127.0.0.1:5180/`, or run `start.bat` on Windows. The pinned MomoWorkbench package is included in `vendor/`; sibling repositories are not required.

The editor includes 168 sound effects and 72 playable instruments. Search using English or Chinese names, adjust and audition an effect, or write notes on an instrument track. Synthesized effects are cached with the editor. Recordings download on demand. Each recorded instrument links to its sources and license terms. Import personal files or subscribe to other catalogs in Manage resources.

```sh
npm test
npm run build
npm run preview
```

`dist/` is a complete multi-file static site. Serve it over HTTP/HTTPS; a standalone HTML download is not currently provided. GitHub Actions tests, builds and deploys after pushes to `main`, without committing build artifacts. Drafts do not automatically transfer between online, localhost and other deployment origins.

## Samples and third-party components

Official and third-party libraries carry their complete definitions, audio dependencies, source records and licenses. The app repository does not keep library copies, manifests, mappings or asset lock files. Imported material retains its own licensing. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for encoder versions, licenses and source locations.

## Feedback

Include reproduction steps, browser version, screenshots and a minimal shareable `.soundforge` project when reporting an issue. Access to the [repository](https://github.com/BreezyMomo/MomoSoundForge) and its documentation follows the repository's visibility settings.
