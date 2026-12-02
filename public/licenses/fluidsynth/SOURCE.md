# FluidSynth 2.6.3

MomoSoundForge renders SoundFont presets with FluidSynth 2.6.3, distributed under LGPL-2.1-or-later. The separately loadable WebAssembly binary uses the upstream DSP and the embedded OS abstraction, with a small in-memory file reader for portable projects.

The upstream source is pinned to [FluidSynth commit cd8b576](https://github.com/FluidSynth/fluidsynth/tree/cd8b576ae6d33b805378356e5b33ec9f9c5b2e1b). The [adapter and build script](https://github.com/BreezyMomo/MomoSoundForge/tree/main/tools/fluidsynth) are distributed with the editor source. Use Emscripten 4.0.16, CMake and the upstream submodules to rebuild the module.

The software license is in [LICENSE.txt](LICENSE.txt). The SoundFont author and sample terms are listed in the instrument library credits.
