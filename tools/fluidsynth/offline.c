/* Offline FluidSynth adapter. Each render owns its settings, font and MIDI channels. */
#include <fluidsynth.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "fluid_audio_convert.h"

/* The audition DLL uses Windows CRT's 15-bit pseudo-random sequence for
 * triangular dither. Recreate that table explicitly so PCM16 is reproducible
 * independently of the host libc. The original synth and conversion remain
 * responsible for shaping, indexing and applying that dither. */
static void reference_dither(void) {
    uint32_t state = 1;
    for (int ch = 0; ch < DITHER_CHANNELS; ++ch) {
        float prev = 0.0f;
        for (int i = 0; i < DITHER_SIZE - 1; ++i) {
            state = state * 214013u + 2531011u;
            float d = ((state >> 16) & 0x7fffu) / 32767.0f - 0.5f;
            rand_table[ch][i] = d - prev;
            prev = d;
        }
        rand_table[ch][DITHER_SIZE - 1] = -prev;
    }
}

typedef struct { const uint8_t *bytes; int32_t size; int32_t offset; } reader_t;
typedef struct { fluid_settings_t *settings; fluid_synth_t *synth; } render_t;
static reader_t pending;

static void *open_font(const char *name) {
    if (strcmp(name, "memory.sf2") || !pending.bytes) return NULL;
    reader_t *reader = malloc(sizeof(*reader));
    if (reader) *reader = pending;
    return reader;
}
static int read_font(void *dest, fluid_long_long_t count, void *handle) {
    reader_t *reader = handle;
    if (count < 0 || count > reader->size - reader->offset) return FLUID_FAILED;
    memcpy(dest, reader->bytes + reader->offset, (size_t)count);
    reader->offset += (int32_t)count;
    return FLUID_OK;
}
static int seek_font(void *handle, fluid_long_long_t offset, int whence) {
    reader_t *reader = handle;
    int32_t base;
    switch (whence) {
      case SEEK_SET: base = 0; break;
      case SEEK_CUR: base = reader->offset; break;
      case SEEK_END: base = reader->size; break;
      default: return FLUID_FAILED;
    }
    if (offset < -base || offset > reader->size - base) return FLUID_FAILED;
    reader->offset = base + (int32_t)offset;
    return FLUID_OK;
}
static int close_font(void *handle) { free(handle); return FLUID_OK; }
static fluid_long_long_t tell_font(void *handle) { return ((reader_t *)handle)->offset; }

void momo_sf_close(render_t *render) {
    if (!render) return;
    if (render->synth) delete_fluid_synth(render->synth);
    if (render->settings) delete_fluid_settings(render->settings);
    free(render);
}
render_t *momo_sf_open(const uint8_t *bytes, int32_t size, int bank, int program) {
    if (!bytes || size < 12 || size > 24*1024*1024 || bank < 0 || bank > 128 || program < 0 || program > 127) return NULL;
    render_t *render = calloc(1, sizeof(*render));
    if (!render) return NULL;
    if (!(render->settings = new_fluid_settings())) goto fail;
    fluid_settings_setnum(render->settings, "synth.sample-rate", 44100);
    fluid_settings_setnum(render->settings, "synth.gain", 0.16);
    fluid_settings_setint(render->settings, "synth.reverb.active", 0);
    fluid_settings_setint(render->settings, "synth.chorus.active", 0);
    if (!(render->synth = new_fluid_synth(render->settings))) goto fail;
    reference_dither();
    fluid_sfloader_t *loader = new_fluid_defsfloader(render->settings);
    if (!loader) goto fail;
    if (fluid_sfloader_set_callbacks(loader, open_font, read_font, seek_font, tell_font, close_font) != FLUID_OK) {
        delete_fluid_sfloader(loader);
        goto fail;
    }
    fluid_synth_add_sfloader(render->synth, loader);
    pending = (reader_t){bytes, size, 0};
    int sf = fluid_synth_sfload(render->synth, "memory.sf2", 1);
    pending = (reader_t){0};
    if (sf < 0) goto fail;
    for (int ch = 0; ch < 16; ++ch) {
        if (ch != 9 && fluid_synth_program_select(render->synth, ch, sf, bank, program) != FLUID_OK) goto fail;
    }
    return render;
fail:
    momo_sf_close(render);
    return NULL;
}
void momo_sf_note(render_t *render, int channel, int key, int velocity) {
    if (velocity) fluid_synth_noteon(render->synth, channel, key, velocity);
    else fluid_synth_noteoff(render->synth, channel, key);
}
int momo_sf_write(render_t *render, int count, int16_t *interleaved) {
    return fluid_synth_write_s16(render->synth, count, interleaved, 0, 2, interleaved, 1, 2);
}
