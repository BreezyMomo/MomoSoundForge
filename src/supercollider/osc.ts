// Only the OSC messages emitted by the two trusted instrument programs cross the engine boundary.
const encoder = new TextEncoder();
const align = (length: number) => Math.ceil(length / 4) * 4;
function stringBytes(text: string) {
  const bytes = encoder.encode(text);
  const padded = new Uint8Array(align(bytes.length + 1));
  padded.set(bytes);
  return padded;
}
export function osc(
  address: string,
  ...args: (number | string | Uint8Array)[]
) {
  const types = args.map((v) =>
    typeof v === "string"
      ? "s"
      : typeof v === "number"
        ? Number.isInteger(v)
          ? "i"
          : "f"
        : "b",
  );
  const parts = [stringBytes(address), stringBytes("," + types.join(""))];
  args.forEach((v, i) => {
    if (typeof v === "string") parts.push(stringBytes(v));
    else if (typeof v === "number") {
      const bytes = new Uint8Array(4);
      const view = new DataView(bytes.buffer);
      if (types[i] === "i") view.setInt32(0, v);
      else view.setFloat32(0, v);
      parts.push(bytes);
    } else {
      const bytes = new Uint8Array(4 + align(v.length));
      new DataView(bytes.buffer).setInt32(0, v.length);
      bytes.set(v, 4);
      parts.push(bytes);
    }
  });
  const message = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const part of parts) {
    message.set(part, pos);
    pos += part.length;
  }
  return message;
}
