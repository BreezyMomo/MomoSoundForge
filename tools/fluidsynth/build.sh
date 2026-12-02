#!/usr/bin/env bash
# Run with Emscripten 4.0.16 and CMake, pointing at the fixed FluidSynth source and a build directory.
set -eo pipefail
src="$(cd "$1" && pwd)"
build="$(mkdir -p "$2" && cd "$2" && pwd)"
repo="$(cd "$(dirname "$0")/../.." && pwd)"
test "$(git -C "$src" rev-parse HEAD)" = cd8b576ae6d33b805378356e5b33ec9f9c5b2e1b
emcmake cmake -S "$src" -B "$build" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -Dosal=embedded \
  -Denable-network=OFF -Denable-ipv6=OFF -Denable-floats=ON -Denable-signalsmith=OFF \
  -Denable-libsndfile=OFF -Denable-oss=OFF -Denable-readline=OFF \
  -DCMAKE_C_FLAGS="-ffp-contract=off" -DCMAKE_CXX_FLAGS="-ffp-contract=off -fconstexpr-steps=2147483647"
cmake --build "$build" --target libfluidsynth --parallel 8
emcc -O3 -I"$src/include" -I"$build/include" -I"$src/src/drivers" -c "$repo/tools/fluidsynth/offline.c" -o "$build/offline.o"
em++ -O3 "$build/offline.o" "$build/src/libfluidsynth.a" --no-entry \
  -sSTANDALONE_WASM=1 -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=33554432 -sMAXIMUM_MEMORY=201326592 \
  -sEXPORTED_FUNCTIONS='["_malloc","_free","_momo_sf_open","_momo_sf_close","_momo_sf_note","_momo_sf_write"]' \
  -o "$repo/src/soundfont/fluidsynth-2.6.3.wasm"
