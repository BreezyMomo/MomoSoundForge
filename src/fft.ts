/** Windowed FFT. Reuse the buffers across frames. Size must be a power of two. */
export function spectrumFrame(size: number) {
  const re = new Float64Array(size), im = new Float64Array(size);
  const hann = re.map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const cos = re.map((_, i) => Math.cos(2 * Math.PI * i / size));
  const sin = re.map((_, i) => -Math.sin(2 * Math.PI * i / size));
  return (samples: Float32Array, offset: number) => {
    im.fill(0);
    for (let i = 0, j = 0; i < size; i++) {
      re[j] = (samples[offset + i] ?? 0) * hann[i];
      let bit = size >> 1;
      while (j & bit) { j ^= bit; bit >>= 1; }
      j ^= bit;
    }
    for (let half = 1; half < size; half *= 2) {
      for (let k = 0; k < half; k++) {
        const index = k * size / (half * 2), c = cos[index], s = sin[index];
        for (let i = k; i < size; i += 2 * half) {
          const j = i + half;
          const x = c * re[j] - s * im[j], y = c * im[j] + s * re[j];
          re[j] = re[i] - x;
          im[j] = im[i] - y;
          re[i] += x;
          im[i] += y;
        }
      }
    }
    return { re, im };
  };
}
