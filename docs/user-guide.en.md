# MomoSoundForge user guide

[中文](user-guide.md) · [README](../README.en.md) · [Local setup and deployment](development.md)

For a cue that sounds clear even when triggered rapidly, start with [sound effects](#sfx). For background music, [start with how the player should feel](#mood) or use a two-track template to [expand four bars to eight](#music), [check the loop seam](#loop) and [export both versions](#export).

<a id="start"></a>

## Start and save

On your first visit, look for **Start creating** in the center of the editor. Choose **Make a sound**, **Write by mood**, **Import audio**, **Start blank** or **Open project**. You can also preview a template and click its name to create an editable project.

When you return to the site, the editor tries to resume your last local draft. Use **My projects** in the toolbar to switch drafts or **New project** to pick another starting point. If you're just browsing, close the panel to return to your editing position. Starting from a template or an original sketch creates a separate project.

| Goal | Action |
| --- | --- |
| Resume work | Open the autosaved draft in **My projects** on the same site in the same browser. Look for a **Parallel edit copy** if another tab saved first. Clearing site data can remove drafts. |
| Back up a project or change devices | Click **Save project** or press Ctrl/Cmd+S to download a `.soundforge` file with groups, scores, sound settings and required samples. Stay online while any missing recordings download. Check your backup with **Open project**. |
| Reuse a sound | Click **Save current work as resource** to add it to a [local library](#resources). |
| Play a sound in a game | Choose **Export…** to create audio. Save the project separately for later changes to notes, mix or loop points. |

Ctrl/Cmd+Z undoes an edit and Ctrl/Cmd+Shift+Z redoes it. Up to 50 steps are available until reload. Press Enter or leave a numeric field to commit the value. Esc cancels pending input. Layout, language, appearance and monitor level stay out of project files.

<a id="sfx"></a>

## Make a sound effect for repeated triggers

### Start with a layered template

In **New project**, audition Footstep, Sword strike, Charged spell, Explosion or Treasure pickup. Click a name to open its layers and four linked controls. For a lighter, faster step, decrease **Weight** and raise **Stride speed** to shorten the gap between heel and forefoot. **Wood → stone** blends contact layers and adjusts the scuff. **Reset controls** resets these four settings only.

Open **Sound check** next to the project name to compare the master mix before and after the last edit. RMS matching attenuates the louder preview only. Review peaks, attack, decay, tail, five energy bands and prominent frequencies. With a loop region you can audition the seam. Use the nearby play buttons to check overlaps or sudden jumps before adjusting a layer or a boundary. Layers may intentionally share a frequency band.

### Start from the sound library

1. Choose **Make a sound** under **Start creating** or **New project**. Search by use, such as “pickup” or “wind”. Click a card to listen and again to stop. If results are empty, clear category and source filters.
2. Choose a sound with **Adjust** and change one control. Under **Compare sounds**, switch between **Play original** and **Play adjusted**. Try shortening the decay and listen for a clearer start to each hit.
3. Where available, use **Play 3 hits** to check for excessive overlap. The preview triggers three hits 0.2 seconds apart. **Export WAV** and **Add to work** keep a single hit. If you have local drafts, **Add to work** lets you choose a new project or an existing draft.
4. To add a second layer, open **Sound resources** in the editor and choose **Add effect** or **Insert clip**. Move the second layer slightly later, lower its volume and toggle mute to compare. Below the waveform, use **Work duration → Fit all sounds** and check for extra silence or a cut-off tail.

**For ambience**, start with wind and add one or two quiet bird calls at different times. [Set up a loop](#loop) and listen twice. If the same call stands out on every pass, lengthen the loop or trigger the call separately in the game.

**Drop the same crate several times.** Choose **New project → Falling crate**. In **Shape the crate impact** above the timeline, choose **Empty** and **Stone**, then click **Full sound**. Switch to **Metal pieces** and increase the impact strength. Listen for the bounce and rattle. The three tracks control contact, the crate body and the contents. Editing a property outside the template, such as pan, hides the linked controls to protect your changes. Undoing those edits restores the controls.

Open **Crate variations** and try **Repeat trigger**. With metal pieces inside, enable **Keep crate body** and choose **Change rattle**. Select the versions you like and click **Export selected WAVs as ZIP**. To bring a candidate back to the timeline, choose **Apply** on that candidate, then **Apply to this project**. Use **Cancel** to discard the changes made in the panel.

Open **Variations**, set the seed and variation amount, then click **Generate 5 variations**. Lock an entire layer via its ⋯ menu. Under **Keep unchanged**, choose which properties to preserve across all layers. For example, lock pan when your game controls a footstep's position. Holding pitch also fixes playback speed and length. Holding only length still allows synth frequencies to change. Random detail covers seeds for noise and alternate recordings. The same project, seed, amount and locks reproduce the same results. Zero amount keeps the original sound.

All variations start selected. **Match preview levels** matches RMS to the lowest-numbered checked variation, subject to peak protection. Listen individually, apply one, click **Play in scene** to rotate through your selection, or [export the selected variations](#export). Preview settings leave your project and exported audio unchanged.

## Preview in a game scene

Click the gamepad icon **Game scene preview** in the playback bar. Choose the current mix or one track as the triggered sound. Try **Walk**, **Run**, **Pickups**, **Combo** or **Rapid fire**. **Custom** gives you 1–20 triggers per second and 1–12 triggers in total. With several variations checked, choose **Rotate selection**. Each round shuffles the selection without immediately repeating the previous clip. Reuse a seed to hear the same order.

Choose a background or **Load preview audio** and adjust its volume. When your current mix is the background, you can **Repeat work loop region** if set. Compare **Triggers only** with **Play scene** to hear whether the sound stands out. Previews last up to 12 seconds. If overlapping sounds trigger peak protection, the panel shows the gain reduction and applies it to both previews.

For example, load dialogue and swap sources to make the dialogue the triggered sound. Load a second file to hear whether the music masks the dialogue. Local audio uses the standard audio import limits and stays in this dialog only.

For a **Music transition**, choose the two sounds and adjust the crossfade. The first clip plays alone for up to three seconds before the second starts from its beginning. Overlap is capped at half the shorter clip. The waveform shows the actual timing. Set the crossfade to zero to hear a hard cut.

<a id="mood"></a>

## Write music for how the player should feel

Imagine a player returning to the village after a battle to talk with friends. The player should feel safe, and the music needs to leave room for dialogue.

1. Click **Write by mood**. On your first visit, no mood is preselected. Type “Back in the village, the player finally feels safe”. The editor uses keywords to suggest **Calm**. You can also choose a mood directly.
2. Listen to the three suggested reference clips. Try **More references** for another set or open **Music emotion map** and click the dots to hear more clips.
3. When a clip fits your scene, choose **Use as reference**. To hear the original Calm sketches without a reference, or if you’re offline, choose **Skip references**.
4. Choose **Local sketches A / B** and click **Preview loop A**, then **Preview loop B**. Each click selects and plays an original four-bar loop. Click the same one again to stop. A leaves more space and B has a busier rhythm. Speak a line of dialogue over each one and listen for the melody competing with your voice. Click **Change reference** to try another clip.
5. If A suits this scene better, select it again and click **Create music from A**. The new project has separate tracks for melody, accompaniment and bass, with a four-bar loop already set. Try lowering the melody or [changing its instrument](#instruments), then [check the seam](#loop).
6. To try a different atmosphere, open **Direction** in the toolbar and select **Mysterious**. Creating a new sketch keeps your previous project intact. To keep editing the melody you already wrote, close the panel.

**What changes with a reference?** If you picked Calm, the editor keeps that mood when you change clips. For local sketches, listener ratings of arousal and pleasantness guide tempo and tone brightness. The displayed BPM belongs to the sketch. To discuss clips with someone else, choose **Keep reference** on the map and then **Copy music brief**.

### Compose music for your scene

Choose a reference or skip it, then click **AI composer**. Try “The rain just stopped in the village. Use a single instrument and leave room for dialogue.” Set the duration from 1 to 120 seconds, including decimals, and choose **Loop** or **Natural ending**. **Takes** defaults to 1. Choose 2 or 3 to compare different approaches.

1. [Connect the local service](ai-authoring.en.md#compose). Use **Compose music** with your own model or choose **Use external AI (MCP)** and give the instructions to your connected AI client. Sampled instruments may need a download the first time you use them.
2. Click a take to listen. If you like A’s melody, choose **Revise take A** and try “Keep the melody and change the instrument.” Click **Revise music** with your model or **Revise with external AI (MCP)**. Use **Previous takes** to compare rounds. For a different direction, choose **Start fresh** before generating again.
3. Use the create button for the selected take to start a new project. Closing the dialog or changing the reference, mood or scene clears pending takes. You can switch to local sketches and back to compare them.

AI composer estimates rhythm density, tone, dynamics and harmonic tendencies on your device. Tempo or harmony estimates are omitted when evidence is weak. Listener ratings still work if analysis fails. Submitting shares your scene, instructions, reference features, instrument list and score format with the AI. Revisions include the current scores and your feedback. The recording stays on your device.

A saved `.soundforge` includes editable notes, tempo, instrument settings and any loop region. You can edit and export it on another device without reloading references or connecting AI again.

<a id="music"></a>

## Expand four bars of music to eight

1. Choose **New project → Village at night**. This two-track template starts without a loop region. Play it once to identify the melody and accompaniment. Click **Notes** beside the track to close the open grid, then switch to **Phrases**.
2. Set **Work tempo** to 120 BPM and choose **4 bars** per phrase. Each bar has four beats and takes two seconds at 120 BPM.
3. Click the first melody block, then Ctrl/Cmd-click the first accompaniment block. Choose **Repeat next**. Bars 5–8 now hold independent copies. The first four bars stay intact.
4. Double-click the melody in the second half. Drag the final note to a nearby playable pitch or lengthen it by its right edge. Return to Phrases, select the second half and listen for the new ending.
5. [Set up a loop](#loop) for the first four bars, lasting eight seconds. Keep the second half as an ending. Switch between **Loop** and **Full** to compare.
6. In [Export](#export), choose WAV and enter `level` as the filename prefix. Keep the work at eight bars, leave silence trimming and padding off, and disable natural tails. Click **Export both (ZIP)**. Unzip the files and check that `level_loop.wav` lasts 8 seconds and `level_full.wav` lasts 16 seconds.

**Starting from scratch?** Choose an instrument in Sound resources and click **Add track**. Open **Notes** or **Drum hits** beside the track, write a rhythm, then add a second instrument track for the melody. Choose **Layout → Music arrangement** for more timeline space. **Focus** temporarily hides other panels. Use **Exit focus** or Esc to restore them.

**Before changing tempo**, save a version. Work tempo ranges from 20 to 300 BPM. Notes keep their timing in beats. Duration and loop range follow tempo in instrument-only projects. With recordings, other effects or video, check starts, endings and loop points in seconds. If slowing down would exceed rendering limits, the previous tempo stays in place.

<a id="phrases"></a>

## Arrange phrases

**Phrases** divides each score at bar lines on the current timeline. Blocks span two bars by default. Choose one or four to change the selection size. Each block includes every part on that track whose notes start inside it. Held notes stay with their starts. Switch to [Tracks](#tracks) to move or trim a whole clip.

| Goal | Action |
| --- | --- |
| Listen | Click a block, then **Play phrase**. With multiple blocks, **Play range** plays the mix from the first selected block to the end of the last, including gaps and other audible tracks. |
| Select across tracks or along one track | Ctrl/Cmd-click to add or remove blocks across tracks. Shift-click a second block on the same track for a range. Gaps retain their spacing. |
| Move or copy | Drag horizontally to move, or Ctrl/Cmd-drag to copy. Alternatively choose **Copy to…** or, for a multiple selection, **Move to…**. Click a destination on a selected track. Its leftmost selected block aligns with that position. All blocks shift the same distance on their own tracks. Esc cancels. |
| Repeat a rhythm or section | Choose **Repeat next**. The repeat distance spans the earliest through the latest selected block. Edit the new notes independently. |
| Fill a gap or edit notes | Double-click an empty slot. Adding the first note in the highlighted grid extends the clip earlier or later if needed. Double-click an existing block to edit it. Use the left and right arrows to move between slots and Enter to open one. |

A move may overlap its own starting position. If another note starts or sustains into a destination, the whole operation stops. Choose a free slot. One undo restores all tracks involved. Clip loops, reverse playback, group timing or trimmed edges may restrict block edits. Double-click an existing block to edit its source notes. Switch to **Full** to hear material placed outside the project loop.

### Compare a revised phrase with the original

In **Phrases**, select a block or Shift-click adjacent blocks on one track, then choose **Revise phrase**. Hear **Original**, then try **Fewer notes** or **Softer**. Switch between **Solo track** and **Hear in mix**. Clicking a take selects and plays it. **Apply selected take** changes the work in one undoable step. Notes held across either edge stay intact.

Adding vibrato to an existing note keeps its slide, bend and volume curve. The dialog flags any notes that newly run out of recorded sound or release past the clip boundary. Compare the ending with the original before applying a take.

To use your own instructions, [connect the page and configure a model or external client](ai-authoring.en.md) under **AI tools** first. Try selecting bars 5–8 of the bass and asking “Keep each downbeat and thin out the other notes.” The AI receives instructions, selected notes, tempo, instrument names and playable ranges for this track. An external client can follow the instructions in the dialog to submit a take for review.

Restore normal playback first on reversed clips and groups with altered playback ranges. Repeating clips share a pattern across passes. Select the entire repeating clip to revise all passes together. Edits that would shift alternating sample choices outside the selection are rejected.

### Write or copy a single part

- Click a pitch or drum name to try it, an empty cell to add a note or an existing note to hear it. Drag horizontally to change timing, vertically to change pitch or drum, or drag the end of a sustained note to resize it. Choose **Grid step** for spacing, hold Shift to bypass snapping and use Delete to remove a selected note. One-shot sounds have no length handle.
- Select a note to edit pitch, strength, start beat and duration. Use **Find melody** to return to existing notes, **Used pitches only** to review them or **Melody range** to write nearby pitches. For instruments with chord actions, select notes that start together and try an available strum or arpeggio.
- Click the starting bar, then open **Score tools** from the grid’s ⋯ menu. **Extend by one bar** makes more room. **Copy to next phrase** copies just the current instrument’s eight beats from that bar. Check the beat range first. The default is an exact copy. **Vary note strength slightly** changes only the new notes by up to 5%, in the same direction within each chord. The panel explains occupied destinations and range limits.

<a id="tracks"></a>

## Tracks, mixing and groups

**Navigate.** Right-drag to pan, Ctrl+wheel to zoom around the pointer and Shift+wheel to scroll horizontally. **Pan view** enables left-drag navigation. **Show all** restores the overview. **View → Track height** offers Compact, Normal and Detailed.

**Edit a clip.** Click to select one track, Ctrl/Cmd-click to toggle siblings or Shift-click for a range. Drag a clip’s body to move it. Double-click an instrument clip to open its note grid at that position. Drag its edges to trim while preserving pitch and source material. Use the small upper handles for fades. Select a trimmed clip and choose **Restore full clip** in the selection menu. Changing speed under **Playback** also changes pitch.

**Align.** With a work tempo, enable **Bar snap** to align moves, trims and loop boundaries with bar lines. Arrow keys step by bar. Hold Alt to bypass snapping or Shift for fine adjustments. Esc cancels a drag. Phrases always move in whole blocks. In the note grid, notes can snap to starts on nearby tracks.

**Batch actions.** Check the track count in the toolbar. The track toolbar duplicates or deletes whole tracks. Use phrase controls to copy just the selected blocks. Delete in a row’s ⋯ menu affects only that track.

**Balance.** Use the track controls to audition, mute, solo or change volume. If the track shows **Curve**, open **Track volume** to scale the volume points together. At 100% they retain their current values. Silent points stay silent. Check the new maximum and click **Apply**. If every point is zero, raise one in **Automation** first. For volume driven by a macro, use that control.

| Properties tab | Common tasks |
| --- | --- |
| Sound | Choose a source and shape its tone and envelope. **Replace content** previews a recording or composition in context. Applying it replaces the old notes, child layers and content effects. Position, read range, mix settings and parent effects stay in place. For a shorter replacement, choose **Fit to sound length**. |
| Playback | Set position, read range, speed, reverse playback and duration. **Loop this sound range** repeats only that track’s read range. |
| Mix & FX | Adjust volume, pan and effects. Compare **Before** and **After** to bypass just this sound’s processing temporarily. Exports keep the effects. |
| Automation | Change volume, pan or low-pass filtering over time. Click to add points, then drag or enter values. Each parameter can use automation or a macro, one at a time. |

**Group and reuse.** In Tracks, select sibling tracks and choose **Selection → Group selected**. Drag a row’s handle to reorder it or place it in a group. Hatching marks areas outside group playback. For a group with altered speed, looping or reverse playback, choose **Edit content** to open its internal timeline. Child effects run before mixing, then group effects apply. Deleting a group also removes its children. Undo restores them.

To drive several layers with one slider, click **Expose** beside a property and set the name, range and mappings under **Composition controls**. You can map parameters in opposite directions or drive a child control from a parent group. Exported audio uses the current settings.

<a id="instruments"></a>

## Compare instruments on the same melody

1. Open a phrase with notes. In the score grid, click the instrument name and choose **Change instrument**. For multiple parts, select the one to change first.
2. Check the preview times and choose **Preview current phrase** for a candidate. Start with **Track only** to hear the tone, then use **In the mix** to check the accompaniment. If the track is muted or excluded by another solo, the preview temporarily plays that track alone. Your mix stays intact.
3. Choose **Apply to this part** to replace the instrument. The preview covers a short phrase, but the change affects the entire part. Check notes marked “!” for playable pitches, articulations and strength ranges. Try **Preview corrected note** before applying a suggested fix. You can undo the instrument change.

Use **Edit instrument** to adjust how notes map to recordings or synthesizers. Use **Change instrument** to keep the performance. **Replace content** replaces the whole sound inside the layer.

<a id="audition"></a>

## What each preview plays

| Control | What you hear |
| --- | --- |
| Main play control or Space | The mix from the playhead. Pause and resume, or click the waveform or ruler to seek. With a loop region, switch between **Full** and **Loop**. |
| Play button beside a track | That track from its own beginning, with its processing and child layers. It skips the wait before the track starts and excludes parent effects. Click again to stop. |
| Auto-preview | Enabled by default. After an edit it plays a short passage near the change. Tone edits may isolate a layer. Volume, mute and solo edits play the mix. Scores use nearby notes. Check the times in **Previewing edit**. Short effects may play in full. The edit playhead stays put. |
| Export panel | The selected range with export processing. Compressed formats play back the decoded result of encoding. |

Release a slider to hear the edit. To work quietly, turn off **Auto-preview**. Your browser remembers this choice. **Monitor level** affects speakers or headphones only. Use mix or export controls to change file loudness.

<a id="loop"></a>

## Make a seamless loop in bars

1. Open **Loop range** below the waveform. With an existing loop, look for **One loop** and its duration. Enable the loop region, then enter start and end times, set edges from the playhead or drag the waveform handles.
2. With a tempo set, fill in **Start at bar** and **Bars per loop**, counting from 1. Choose **Apply loop**. At 120 BPM, four bars starting at bar 1 give an eight-second cycle.
3. Use **Seam crossfade** to smooth the join. Click **Play seam** to repeat the transition, then switch to **Loop** to check the rhythm over a full cycle. After changing the overlap, check the duration again and reapply the bar settings if needed.

**One cycle = selection length − overlap.** An eight-second loop with 0.02 seconds of overlap requires an 8.02-second selection. Applying bars accounts for this overlap. If there is too little room, start earlier, use fewer bars or follow the prompt to shorten or remove the overlap. Without a loop region, **Loop playback** repeats the whole work.

<a id="export"></a>

## Export a full work, loop or variations

1. Open **Export…**. With a loop region, the transport’s **Full** or **Loop** selection sets the initial export range. Switching **Full work** or **Loop** in the panel updates the transport too. Check the output waveform, duration and filename.
2. Choose WAV, FLAC, OGG or MP3, a sample rate of 22.05, 44.1 or 48 kHz and mono or stereo. Prefer WAV or FLAC for precise loops. MP3 may introduce encoding delay. Formats other than WAV load extra encoders on first use.
3. Use **Preview export** or **Preview on repeat**. Check peak, RMS and silence warnings. If the output is unexpectedly silent, check the range and track mute and solo states. Choose **Export silent … anyway** only when silence is intentional.
4. Download the selected format. For both versions, click **Export both (ZIP)**. With the prefix `level` and WAV selected, `level_full_loop.zip` contains `level_full.wav` and `level_loop.wav`.

**Full work** uses the work duration by default. **Include full content and natural tails** extends it through audible clips and decay. Cropped material stays cropped. You can trim leading and trailing silence before resampling and adjusting RMS, then add up to two seconds of pure silence. **Append silence** leaves instrument decay and reverberation unchanged. **Loop** skips tail extension, trimming and padding to preserve the period.

**Export selected variations** creates a ZIP using the current settings. It contains audio and an editable project for each selected version plus a manifest with actual formats, durations and seeds. Filenames retain the original variation numbers. Export preferences stay on this device.

<a id="resources"></a>

## Manage sound resources

- Filter by type, category, source, favorites or recent use. Subscribed resources download on demand. If a library is unavailable, open **Manage resources → Library settings** and check subscriptions and connectivity.
- Where available, choose **Save as my version** to keep an adjusted sound in **My versions (this browser)**. For long-term reuse or sharing, save a resource in a local folder library and back up the folder or export a `.sfresource` file.
- After opening a local resource, choose **Save new version** or **Save as new resource**. Library changes leave copies already in other works intact.
- In **Sound resources → Manage resources → Create or import**, create a source or instrument, or import a file. **New sound source** offers **Use sound controls** and **Create with code**. You can create, preview and use resources before connecting a library. Assign a source to at least one note on a new instrument. Use the row’s ⋯ menu for velocity layers, articulations or alternate recordings. Test it on the keyboard before saving. Instrument definitions hold tones and mappings. The project score holds the melody.

Check sources and licenses before using materials. See [Sound resources and local libraries](sound-resources.en.md), [Instrument parts](instruments.md) and [Third-party notices](../THIRD_PARTY_NOTICES.md). To edit with your own AI client, connect to the current page through **AI tools**. See [AI authoring](ai-authoring.en.md).

<a id="video"></a>

## Time sounds to video

Open **Video reference → Import reference video**. Choose a local file, reference start and segment length. Project time zero aligns with the chosen video start. Step through frames, add named markers at the playhead and snap clips to them. The video soundtrack starts muted and stays out of exports. Projects keep the segment position and markers. When you reopen a project, use **Link / replace video** to locate the original file.

<a id="limits"></a>

## Troubleshoot duration and rendering

| Symptom | What to check |
| --- | --- |
| The ending is missing or has extra silence | Blank projects start at 10 seconds. The minimum is 0.1 seconds. Enter seconds under **Work duration**. **Fit all sounds** lengthens or shortens the work to the end of audible content. **Set to playhead** sets an explicit end. Both preserve pitch. Restore the read range first if a clip was trimmed. |
| An edit is inaudible | Switch to **Full**. Check mute, solo, volume curves, group playback bounds and unplayable notes. Check whether the waveform still shows the previous successful render. |
| Rendering failed | Choose **Undo last edit** or **Retry render**. For a capacity error, shorten unused sections of clips and their sources, use fewer layers or simplify effects. A long source can still consume rendering resources after shortening the work window. |
| A local file cannot be imported | Use audio your browser can decode. Each audio file is limited to 24 MiB. Import uses the first two channels, with up to 5,760,000 frames per channel and a 24 MiB budget for decoded samples. Reference videos are limited to 80 MiB. |

Each level allows up to 16 direct layers. Projects allow six levels of nesting and up to 128 layers in total. A score can contain up to 256 notes, with 1,024 across the project. Rendering memory and processing costs constrain duration. Ten seconds is the starting length of a blank work.
