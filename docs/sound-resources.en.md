# Sound resources and local libraries

[简体中文](sound-resources.md) · [User guide](user-guide.en.md) · [AI authoring](ai-authoring.en.md)

## Make a coin pickup sound

1. Choose **Make a sound** under **Start creating** or **New project**. To add a layer directly to your current work, open **Sound resources**. Search for “pick up money” to find **Coin Pickup** in the bundled library. Click the card background or its play button to listen. Click again to stop. Some effects are grouped. Use the arrow next to the count to compare individual sounds.
2. Click **Adjust** to see the controls available for this sound. **Auto-preview** plays the sound once after an edit. The top of the panel shows which values changed. Switch between **Play original** and **Play adjusted** without losing your changes. **Reset to default** clears the adjustments.
3. Try **Play 3 hits** to hear how the tails overlap when the player collects several coins. The three hits are 0.2 seconds apart. The preview reduces both channels together if the combined peak gets too high. This option is for short effects up to three seconds long. It excludes works with scores or loops. Click again to stop.
4. For a game-ready file, click **Export WAV** on the card or in the adjustment panel. It exports a single hit with the current adjustments and rendered tail. In **Make a sound**, choose **Add to work** to select a local draft or start a new project. If you have no drafts, the editor creates a project. To layer the sound into your current work, click **Add effect** in **Sound resources**.

An **Adjusted** badge means the card uses your current settings for playback, quick WAV export and insertion into a work. The tab remembers each sound’s adjustments until you reload. To keep a synthesizer setting, choose **Save as my version**, name it, then select **My versions (this browser)** under **All libraries**. These versions use this browser’s site storage.

**Export resource file** saves an editable `.sfresource`. The card’s “…” menu exports the version stored in that library entry. If the card has no “…” button, open **Manage resources** for the full menu. To back up a new synthesizer setting, save your own version first and export from its menu. You can also add a sound to a work and use **Save project** to download an editable `.soundforge`. See the [user guide](user-guide.en.md) for full mixes, loops, other audio formats and variation ZIPs.

## Find effects, instruments and arrangement clips

Search by name or purpose, then narrow the results by category, sound generation, library, favorites or recent use. If a sound seems missing, check the active filters. When the type filter hides matching instruments, **View instruments** switches the type and keeps the search. List and grid views display the same resources.

| Goal | Action in the editor |
| --- | --- |
| Add a single sound | In **Sound effects**, preview recordings or synthesized sounds and choose **Add effect**. |
| Write a melody or drum part | Choose an instrument and click **Add track**. Enter notes on the new track. The preview notes stay out of your score. |
| Reuse an existing layered sound or passage | Under **Arrangement clip**, choose **Insert clip**. The clip brings its layers, notes and processing into your work. |

To start with a melody before choosing instruments, try [Write by mood](user-guide.en.md#mood). Listen to the three suggested clips and choose **Use as reference**, or choose **Skip references**. Listener ratings for the clip influence the original sketch’s tempo and tone brightness. The recording stays out of the project. Creating music from A or B gives you a four-bar loop with separate melody, accompaniment and bass tracks.

When replacing an instrument on an existing track, preview candidates with the current phrase. Choose **Track only** to hear detail or **In the mix** to hear how it sits with the other parts. If the track is muted or excluded by a solo, the preview temporarily isolates it and preserves your mix settings. Applying the choice changes the instrument. If notes are silent, check the pitch and velocity coverage for their playing style.

### What a resource contains

- A **recording** holds audio and playback settings such as original pitch, tuning and gain. A **synthesizer** holds a generating algorithm, parameters and defaults. Both can supply sounds for instrument notes.
- An **instrument** maps notes or drum pieces to sources. A mapping can include several velocity levels, playing styles and alternate takes. The work’s score holds the melody and rhythm.
- A **work resource** can contain layers, synthesizers, recordings, instrument performances, groups and effects. Adding it creates an independent instance. Later library updates or deletions leave existing instances intact.

One instrument card can depend on a complete set of recordings. The browser shows the entries published by each library, so the card count does not tell you how many samples an instrument contains. When you save an instrument to a local folder library, the editor also creates or reuses individual source entries for its recordings and synthesizers. Identical audio shares storage. Each mapping can have its own pitch, velocity and gain settings.

## Create, import and edit

Open **Sound resources → Manage resources → Create or import**. In **Make a sound**, you can open **Create or import** directly.

- **New sound source**. Choose **Use sound controls** for a basic oscillator or a custom expression. **Create with code** lets you write and preview supported SuperCollider sources.
- **New instrument**. A pitched instrument lets you set the lowest and highest notes, assign individual sounds, paste a supported SynthDef or import a `.scd` file. In a drum kit, name each piece and assign its source. See the [instrument guide](instruments.md).
- **Import file**. Audio the browser can decode opens as a recording. You can set the original pitch for a single note. A `.scd` file opens as editable source code. Open a `.sfresource` or `.soundforge` to review and audition the contents before deciding whether to save them to a local library.

You can create, preview, export and use resources without connecting a folder. The resource editor has its own undo and redo history of up to 30 steps. Text fields keep native text undo. Elsewhere in the dialog use Ctrl/⌘+Z to undo and Ctrl/⌘+Shift+Z or Ctrl/⌘+Y to redo. When closing a draft with unsaved edits, choose to keep editing or press Esc to return to the draft.

### Assign sources to notes

Click a key or a mapping row to audition. The playing row offers Stop. Selecting another row switches the preview. Assign an existing recording or synthesizer, or create a source and assign the draft directly. If saving succeeds but assignment fails, the source remains in the local library and can be selected again.

Replacing one row changes only that setting for that note. An individual mapping takes priority over a shared range. Removing the individual mapping restores shared coverage. Editing the shared range affects all notes it covers. Assigning a C3 recording to C4 transposes it up an octave. An unpitched recording plays at its original speed. A synthesizer must support pitch control to follow the keyboard.

| Goal | Action |
| --- | --- |
| Different sounds for soft and hard notes | **Add strength level** splits the current range in two. Existing sounds and takes stay in the softer range. Choose a new source for the stronger range or cancel to keep the original setup. One source covers all velocities by default. Check **Trigger velocity** for the actual range. |
| Variation on repeated notes | **Add alternate take** assigns another source to the same note, velocity and playing style. Repeated notes rotate deterministically with a fixed seed. Auditioning a row plays that take alone. |
| Several articulations on one note | **Add playing style** lets you name a style such as plucked or short and choose its source. The note editor offers that style. Assign it separately to other notes as needed. |
| Reuse a setup across a range | **Use for other notes…** fills empty notes and skips existing assignments. Recordings transpose from their original pitch. Check the sound across wide intervals. |
| Let a drum hit ring out | Under **Recording playback** choose **Play through on trigger**. The recording plays to its end, bypassing sustain loops and release samples. Switch back to **Follow note length** to restore those settings. |

Lengthening a note cannot extend a short recording without a sustain loop. A parent crop or the work’s end can also cut off a sound. Resolve any mappings outside the new range before narrowing it. If velocity mappings conflict, resolve the overlaps before copying them.

## Library settings and backups

Open **Manage resources → Library settings** to manage local libraries and subscriptions. In **Make a sound**, you can open **Library settings** directly.

- **Local library folder**. In a browser that supports folder access, choose **Create / open local library…**, select a dedicated folder and grant read/write access. Use **Authorize connection** if access expires. For a catalog error, check the reported file and choose **Check again** after fixing it, or choose another library. **Close local library** disconnects the folder and leaves the files in place.
- **External libraries**. Add a public HTTPS catalog URL. Enabled, loaded catalogs are searchable together. Identical remote entries may share a card listing several sources. Use **Download to local library** in the card menu to collect all dependencies. Identical content can be reused. Subscriptions live in the browser. Disabling or removing one keeps saved resources. The bundled library works independently. See the [remote library rules](remote-sound-libraries.md).
- **Save current work as resource**. Use this action in the editor to save the entire work. After opening a work from a local library, you can **Save new version** or **Save as new resource** during that session. Creating a work, importing a project file, reloading the page or switching libraries clears the original save destination. If a version conflict occurs, reload the entry or save as a new resource.

To back up the library, copy the entire folder. To share one sound, use a `.sfresource` or `.soundforge` downloaded through the editor. Both packages include all dependencies, even for notes you have never played. The first save of a large instrument may need a network connection to fetch more recordings. Browser caches can be cleared.

### Folder layout and limits

A `momo.sound-library/v2` folder uses the following files together.

| Path | Purpose |
| --- | --- |
| `index.json` | Names, versions, previews and content IDs. Up to 2,000 entries and 4 MiB. |
| `resources/*.sfresource` | Entry manifests referencing shared data in the folder. Copying a manifest alone leaves dependencies behind. |
| `objects/*.json` | Immutable definitions shared by content ID. |
| `audio/*.pcm.gz` | Losslessly compressed recordings shared by audio ID. |

Entry IDs and versions protect against conflicting saves. Editing the sound creates a new content ID. Existing works keep their original references. Deleting a listing leaves shared objects and historical manifests intact. The editor does not yet offer automatic garbage collection, version browsing or automatic migration of older projects and libraries.

A portable package can contain up to 768 MiB of packed data and 1.5 GiB of PCM dependencies across up to 2,048 recordings. Active rendering has a separate 24 MiB decoded PCM budget. See the [immutable resource specification](immutable-resource-architecture.md).

## Synthesizer algorithms

A `momo.synth/v1` definition supports `oscillator-v1`, `expression-v1` and `supercollider-v1`. This frequency modulation expression uses a custom `brightness` parameter. Give it a variable name, display name, minimum, maximum, step and default.

```text
sin(2*pi*phase + brightness*sin(6*pi*phase)*exp(-3*t))
```

- Inputs include `t` in seconds, `phase` accumulated at the current frequency from 0 to 1, `frequency` in Hz, `duration` in seconds, `velocity` from 0 to 1 and `pi`.
- Use numbers, parentheses, `+ - * /` and the functions `sin`, `cos`, `tanh`, `abs`, `exp`, `sqrt`, `floor`, `fract`, `min`, `max`, `pow` and `clamp`. The `noise()` function uses a fixed seed.
- Finite output is clamped to −1 through 1, then passes through the envelope, filter, drive and processing chain. Each expression allows up to 2,048 characters, 256 tokens, 128 operations, 16 levels and 16 parameters. The whole render also has a computation budget.
- Expressions cannot run JavaScript, access properties, assign values, loop, access external data, implement feedback state or run plugins. See [SuperCollider support](supercollider.md) for the supported source language.

An instrument’s synth region stores a `synth` snapshot, optional `synthValues` and an empty `assetId` string. Notes supply pitch and velocity. The `releaseSeconds` value controls the tail after note-off. Recording regions can store root pitch, key range, velocity, alternate takes, release and verified loop settings.

## Prepare resources with AI or the CLI

Download the Skill from **AI tools** and extract it. Run these commands with Node.js 22 or newer from the `momo-sound-forge/` directory that contains `SKILL.md`, `scripts/` and `assets/`. Choose output filenames that do not yet exist.

```sh
node scripts/cli.mjs schema
node scripts/cli.mjs resource-validate --input assets/resources/fm-bell.sfsynth
node scripts/cli.mjs resource-pack --input assets/resources/fm-bell.sfsynth --out fm-bell.sfresource
node scripts/cli.mjs resource-render --input fm-bell.sfresource --out preview.wav
node scripts/cli.mjs resource-project --input fm-bell.sfresource --out editable.soundforge
```

For an instrument, `resource-render` plays a temporary demonstration note and writes a WAV file. The `resource-project` command creates a project with an empty score for writing notes. See the [examples](../examples/resources/) and `schema.resources` for definition formats.

Set `schema` to `momo.sound-resource/v1` and include `id`, a positive integer `version`, `name`, `kind`, `category`, `description`, `preview` and `payload`. The preview holds up to 160 finite values from −1 to 1. The value of `kind` determines the payload structure.

- A `recording` uses `momo.recording/v1` with `asset`, `rootMidi`, `tuneCents`, `gainDb`, `releaseSeconds` and an optional `loop`. A recording with `rootMidi: null` maps to `fixedPitch: true`.
- A `synth` uses `momo.synth/v1`, an `instrument` uses `momo.instrument/v1` and a `sound` uses a `momo.soundforge/v4` document with a `root` player. Run `resource-pack` to package the definition and its dependencies for sharing.

Once connected, MCP searches the bundled library and enabled, loaded subscriptions by default. For personal resources use `sound_resources` with `scope: "versions"` for this browser’s saved settings or `scope: "local"` for the connected folder. To save a new entry in that folder, `sound_import_resource` requires a fresh page snapshot and the `destination` returned by the local query. See [AI authoring](ai-authoring.en.md).
