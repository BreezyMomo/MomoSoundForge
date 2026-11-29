// SynthDef v2 uses packed big-endian numbers, Pascal strings and references to earlier UGens.
// https://doc.sccode.org/Reference/Synth-Definition-File-Format.html
export type Rate = 0 | 1 | 2;
export type Wire = { node: number; port: number; rate: Rate };
type Unit = { name: string; rate: Rate; inputs: Wire[]; outputs: number; special: number };
export type Control = { name: string; value: number };
const operations: Record<string, [number, (a: number, b: number) => number]> = {
  "+": [0, (a, b) => a + b],
  "-": [1, (a, b) => a - b],
  "*": [2, (a, b) => a * b],
  "/": [4, (a, b) => a / b],
  min: [12, Math.min],
  max: [13, Math.max],
  pow: [25, (a, b) => (a < 0 ? -(Math.abs(a) ** b) : Math.pow(a, b))],
};

export class SynthGraph {
  readonly constants: number[] = [];
  readonly units: Unit[] = [];
  readonly variables = new Map<string, Wire>();
  constructor(readonly controls: Control[]) {
    const wires = this.unit("Control", 1, [], controls.length);
    controls.forEach(({ name }, i) => this.variables.set(name, wires[i]));
  }

  constant(value: number): Wire {
    if (!Number.isFinite(value) || Math.abs(value) > 1e7) throw Error("resources.scBudget");
    let port = this.constants.indexOf(value);
    if (port < 0) port = this.constants.push(value) - 1;
    return { node: -1, port, rate: 0 };
  }

  unit(name: string, rate: Rate, inputs: Wire[], outputs = 1, special = 0): Wire[] {
    if (this.units.length >= 64) throw Error("resources.scBudget");
    const node = this.units.push({ name, rate, inputs, outputs, special }) - 1;
    return Array.from({ length: outputs }, (_, port) => ({ node, port, rate }));
  }

  binary(op: string, a: Wire, b: Wire): Wire {
    const [special, evaluate] = operations[op];
    if (a.node < 0 && b.node < 0) {
      const x = this.constants[a.port],
        y = this.constants[b.port];
      return this.constant(evaluate(x, y));
    }
    return this.unit("BinaryOpUGen", Math.max(a.rate, b.rate) as Rate, [a, b], 1, special)[0];
  }

  bytes(name: string): Uint8Array {
    const size =
      29 +
      name.length +
      4 * this.constants.length +
      this.controls.reduce((n, c) => n + 9 + c.name.length, 0) +
      this.units.reduce((n, u) => n + 12 + u.name.length + 8 * u.inputs.length + u.outputs, 0);
    if (size > 8000) throw Error("resources.scBudget");
    const buffer = new ArrayBuffer(size),
      view = new DataView(buffer);
    let pos = 0;
    const u8 = (n: number) => {
      view.setUint8(pos, n);
      pos++;
    };
    const i16 = (n: number) => {
      view.setInt16(pos, n);
      pos += 2;
    };
    const i32 = (n: number) => {
      view.setInt32(pos, n);
      pos += 4;
    };
    const f32 = (n: number) => {
      view.setFloat32(pos, n);
      pos += 4;
    };
    const string = (s: string) => {
      u8(s.length);
      for (let i = 0; i < s.length; i++) u8(s.charCodeAt(i));
    };
    i32(0x53436766);
    i32(2);
    i16(1);
    string(name);
    i32(this.constants.length);
    this.constants.forEach(f32);
    i32(this.controls.length);
    this.controls.forEach((c) => f32(c.value));
    i32(this.controls.length);
    this.controls.forEach((c, i) => {
      string(c.name);
      i32(i);
    });
    i32(this.units.length);
    for (const unit of this.units) {
      string(unit.name);
      u8(unit.rate);
      i32(unit.inputs.length);
      i32(unit.outputs);
      i16(unit.special);
      for (const wire of unit.inputs) {
        i32(wire.node);
        i32(wire.port);
      }
      for (let i = 0; i < unit.outputs; i++) u8(unit.rate);
    }
    i16(0);
    return new Uint8Array(buffer, 0, pos);
  }
}
