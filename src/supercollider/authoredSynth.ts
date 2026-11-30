import { SynthGraph, type Control, type Rate, type Wire } from "./synthGraph";

export const MAX_SC_SOURCE = 8192;
export const STARTER_SC_SOURCE = String.raw`SynthDef(\myBell, { |out=0, freq=440, brightness=0.24, tail=0.42, amp=0.32|
    var tone = SinOsc.ar(freq) + (SinOsc.ar(freq * 2.01) * brightness);
    var env = EnvGen.kr(Env.perc(0.004, tail), doneAction: 2);
    Out.ar(out, Pan2.ar(tone * env * amp));
}).add;`;

export class ScSyntaxError extends Error {
  constructor(
    readonly line: number,
    readonly near: string,
  ) {
    super("resources.scSyntax");
  }
}

type Signal = Wire[];
type Argument = [name: string, initial: number | null];
const gainArgs: Argument[] = [
  ["mul", 1],
  ["add", 0],
];
const unary: Record<string, [number, (n: number) => number]> = {
  log: [25, Math.log],
  squared: [12, (n) => n * n],
  exp: [15, Math.exp],
  sin: [28, Math.sin],
  cos: [29, Math.cos],
  tanh: [36, Math.tanh],
  abs: [5, Math.abs],
};
const oscillators: Record<string, Argument[]> = {
  SinOsc: [
    ["freq", 440],
    ["phase", 0],
  ],
  LFTri: [
    ["freq", 440],
    ["iphase", 0],
  ],
  LFSaw: [
    ["freq", 440],
    ["iphase", 0],
  ],
  Saw: [["freq", 440]],
  Pulse: [
    ["freq", 440],
    ["width", 0.5],
  ],
  LFPulse: [
    ["freq", 440],
    ["iphase", 0],
    ["width", 0.5],
  ],
  WhiteNoise: [],
  PinkNoise: [],
  LPF: [
    ["in", null],
    ["freq", 440],
  ],
  HPF: [
    ["in", null],
    ["freq", 440],
  ],
  BPF: [
    ["in", null],
    ["freq", 440],
    ["rq", 1],
  ],
  Hasher: [["in", 0]],
};

// Parse the supported, static part of sclang into a bounded UGen graph; no script evaluation.
function parse(source: string) {
  if (typeof source !== "string" || source.length > MAX_SC_SOURCE) throw Error("resources.scBudget");
  const tokens: { text: string; line: number; start: number }[] = [];
  const lexer =
    /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|\\[A-Za-z_]\w*|"[^"\\\r\n]*"|'[^'\\\r\n]*'|(?:\d+\.\d+|\d+|\.\d+)(?:[eE][+-]?\d+)?|[a-zA-Z_]\w*|[()[\]{},;:=|.!+*/-]/gy;
  let pos = 0,
    line = 1;
  while (pos < source.length) {
    const token = lexer.exec(source)?.[0];
    if (!token) throw new ScSyntaxError(line, source.slice(pos, pos + 16));
    if (!/^(?:\s|\/\/|\/\*)/.test(token)) tokens.push({ text: token, line, start: pos });
    if (tokens.length > 1400) throw Error("resources.scBudget");
    line += token.split("\n").length - 1;
    pos = lexer.lastIndex;
  }
  let at = 0,
    depth = 0,
    outputs = 0,
    seeded = false;
  const peek = () => tokens[at]?.text ?? "";
  const fail = (index = at): never => {
    throw new ScSyntaxError(tokens[index]?.line ?? line, tokens[index]?.text ?? "EOF");
  };
  const eat = (s: string) => {
    if (peek() !== s) return false;
    at++;
    return true;
  };
  const need = (s: string) => {
    if (!eat(s)) fail();
  };
  const identifier = () => {
    if (!/^[a-z][A-Za-z0-9_]{0,31}$/.test(peek())) fail();
    return tokens[at++].text;
  };
  function number() {
    const sign = eat("-") ? -1 : 1,
      token = peek();
    if (!/^(?:\d|\.\d)/.test(token)) fail();
    at++;
    const n = sign * Number(token);
    if (!Number.isFinite(n) || Math.abs(n) > 1e7) throw Error("resources.scBudget");
    return n;
  }
  const wrapped = eat("(");
  need("SynthDef");
  need("(");
  const nameToken = peek();
  if (!/^[\\"']/.test(nameToken) || nameToken.length > 100) fail();
  const name = nameToken.replace(/^\\|^["']|["']$/g, "").trim();
  if (!name) fail();
  at++;
  need(",");
  need("{");
  const controls: Control[] = [];
  const literals = new Map<string, {start:number; end:number; assigned:boolean}>();
  const bodyStart = tokens[at-1].start + 1;
  const bar = eat("|");
  const hasArguments = bar || eat("arg");
  let insertAt = bodyStart;
  if (hasArguments) {
    if (peek() !== "|")
      do {
        const name = identifier();
        if (
          controls.some((c) => c.name === name) ||
          name === "momoGain" ||
          controls.length >= 24
        )
          fail(at - 1);
        const nameEnd = tokens[at-1].start + name.length;
        const assigned = eat("=");
        const start = assigned ? tokens[at]?.start : nameEnd;
        const value = assigned ? number() : 0;
        literals.set(name,{start, end:tokens[at-1].start + tokens[at-1].text.length, assigned});
        controls.push({ name, value });
      } while (eat(","));
    insertAt = tokens[at]?.start;
    need(bar ? "|" : ";");
  }
  const graph = new SynthGraph([
    ...controls,
    ...(controls.some(c => c.name === "momoSeed") ? [] : [{ name: "momoSeed", value: 2048 }]),
    { name: "momoGain", value: 1 },
  ]);
  const c = (n: number) => graph.constant(n);
  const locals = new Map<string, Signal>(controls.map((p) => [p.name, [graph.variables.get(p.name)!]]));
  const mono = (s: Signal) => (s.length === 1 ? s[0] : fail());
  const scalar = (w: Wire) => (w.node < 0 ? graph.constants[w.port] : undefined);
  function args(spec: Argument[], afterFirst = false): Signal[] {
    const slots: (Signal | undefined)[] = Array(spec.length);
    let next = 0,
      named = false;
    if (!afterFirst) need("(");
    if (afterFirst ? eat(",") : peek() !== ")")
      do {
        let index = next++;
        if (tokens[at + 1]?.text === ":") {
          const label = peek();
          index = spec.findIndex(([key]) => key === label);
          if (index < 0) fail();
          at += 2;
          named = true;
        } else if (named) fail();
        if (index >= spec.length || slots[index]) fail();
        slots[index] = expression();
      } while (eat(","));
    need(")");
    return spec.map(([, initial], i) => slots[i] ?? (initial === null ? fail() : [c(initial)]));
  }
  function expand(values: Signal[], make: (inputs: Wire[]) => Wire[]): Signal {
    if (values.some((v) => !v.length)) fail();
    const count = Math.max(1, ...values.map((v) => v.length));
    const result = Array.from({ length: count }, (_, i) => make(values.map((v) => v[i % v.length]))).flat();
    if (result.length > 8) throw Error("resources.scBudget");
    return result;
  }
  function checkDone(w: Wire) {
    if (scalar(w) !== 0 && scalar(w) !== 2) fail();
  }
  function envelope(rate: Rate) {
    need("(");
    need("Env");
    if (peek() === "(") {
      const [levels, times, curves] = args([
        ["levels", null],
        ["times", null],
        ["curve", 0],
      ]);
      if (times.length !== levels.length - 1 || times.length === 0 || !curves.length) fail();
      const control = args(
        [
          ["gate", 1],
          ["levelScale", 1],
          ["levelBias", 0],
          ["timeScale", 1],
          ["doneAction", 0],
        ],
        true,
      ).map(mono);
      checkDone(control[4]);
      const segments = times.flatMap((time, i) => [levels[i + 1], time, c(5), curves[i % curves.length]]);
      return graph.unit("EnvGen", rate, [
        ...control,
        levels[0],
        c(times.length),
        c(-99),
        c(-99),
        ...segments,
      ]);
    }
    need(".");
    const shape = peek();
    at++;
    const specs: Record<string, Argument[]> = {
      perc: [
        ["attackTime", 0.01],
        ["releaseTime", 1],
        ["level", 1],
        ["curve", -4],
      ],
      asr: [
        ["attackTime", 0.01],
        ["sustainLevel", 1],
        ["releaseTime", 1],
        ["curve", -4],
      ],
      linen: [
        ["attackTime", 0.01],
        ["sustainTime", 1],
        ["releaseTime", 1],
        ["level", 1],
        ["curve", 0],
      ],
      adsr: [
        ["attackTime", 0.01],
        ["decayTime", 0.3],
        ["sustainLevel", 0.5],
        ["releaseTime", 1],
        ["peakLevel", 1],
        ["curve", -4],
        ["bias", 0],
      ],
    };
    if (!Object.hasOwn(specs, shape)) fail(at - 1);
    const spec = specs[shape];
    const [a, b, d, e, f, g, h] = peek() === "(" ? args(spec).map(mono) : spec.map(([, n]) => c(n!));
    const [gate, scale, bias, time, done] = args(
      [
        ["gate", 1],
        ["levelScale", 1],
        ["levelBias", 0],
        ["timeScale", 1],
        ["doneAction", 0],
      ],
      true,
    ).map(mono);
    checkDone(done);
    const zero = c(0);
    let levels: Wire[],
      times: Wire[],
      curve: Wire,
      releaseNode = -99;
    if (shape === "adsr") {
      levels = [zero, f, graph.binary("*", f, d), zero].map((w) =>
        scalar(h) === 0 ? w : graph.binary("+", w, h),
      );
      times = [a, b, e];
      curve = g;
      releaseNode = 2;
    } else if (shape === "linen") {
      levels = [zero, e, e, zero];
      times = [a, b, d];
      curve = f;
    } else {
      const held = shape === "asr";
      levels = [zero, held ? b : d, zero];
      times = [a, held ? d : b];
      curve = e;
      if (held) releaseNode = 1;
    }
    const segments = times.flatMap((duration, i) => [levels[i + 1], duration, c(5), curve]);
    return graph.unit("EnvGen", rate, [
      gate,
      scale,
      bias,
      time,
      done,
      levels[0],
      c(times.length),
      c(releaseNode),
      c(-99),
      ...segments,
    ]);
  }
  function ugen(name: string, index: number): Signal {
    need(".");
    const rate: Rate = eat("ar") ? 2 : eat("kr") ? 1 : fail();
    if (name === "EnvGen") return envelope(rate);
    if (name === "Phasor")
      return expand(
        args([
          ["trig", 0],
          ["rate", 1],
          ["start", 0],
          ["end", 1],
          ["resetPos", 0],
        ]),
        (w) => graph.unit(name, rate, w),
      );
    if (name === "Out" || name === "OffsetOut") {
      const [bus, channels] = args([
        ["bus", null],
        ["channelsArray", null],
      ]);
      const target = mono(bus),
        out = graph.variables.get("out");
      if (
        rate !== 2 ||
        ++outputs !== 1 ||
        channels.length > 2 ||
        channels.some((w) => w.rate !== 2) ||
        (scalar(target) !== 0 && target !== out)
      )
        fail(index);
      const gain = graph.variables.get("momoGain")!;
      graph.unit(name, rate, [c(0), ...channels.map((w) => graph.binary("*", w, gain))], 0);
      return [];
    }
    if (name === "Pan2")
      return expand(
        args([
          ["in", null],
          ["pos", 0],
          ["level", 1],
        ]),
        (w) => {
          if (w[0].rate !== rate) fail(index);
          return graph.unit(name, rate, w, 2);
        },
      );
    const ramp = name === "Line" || name === "XLine";
    if (!ramp && !Object.hasOwn(oscillators, name)) fail(index);
    const spec: Argument[] = ramp
      ? [
          ["start", name === "Line" ? 0 : 1],
          ["end", name === "Line" ? 1 : 2],
          ["dur", 1],
        ]
      : oscillators[name];
    const allArgs = [...spec, ...gainArgs, ...(ramp ? [["doneAction", 0] as Argument] : [])];
    const values = peek() === "(" ? args(allArgs) : allArgs.map(([, n]) => [n === null ? fail(index) : c(n)]);
    if (!seeded && (name === "WhiteNoise" || name === "PinkNoise")) {
      graph.unit("RandSeed", 1, [c(1), graph.variables.get("momoSeed")!]);
      seeded = true;
    }
    return expand(values, (w) => {
      const ins = w.slice(0, spec.length),
        [mul, add, done] = w.slice(spec.length);
      if (ramp) {
        checkDone(done);
        ins.push(done);
      }
      if (["LPF", "HPF", "BPF", "Hasher"].includes(name) && ins[0].rate !== rate) fail(index);
      let result = graph.unit(name, rate, ins)[0];
      if (scalar(mul) !== 1) result = graph.binary("*", result, mul);
      if (scalar(add) !== 0) result = graph.binary("+", result, add);
      return [result];
    });
  }
  function unaryOp(name: string, signal: Signal) {
    const [special, evaluate] = unary[name];
    return signal.map((w) =>
      w.node < 0
        ? c(evaluate(graph.constants[w.port]))
        : graph.unit("UnaryOpUGen", w.rate, [w], 1, special)[0],
    );
  }
  const sum = (v: Signal) => (v.length ? [v.reduce((a, b) => graph.binary("+", a, b))] : fail());
  function primary(): Signal {
    if (++depth > 32) throw Error("resources.scBudget");
    const index = at,
      token = peek();
    let value: Signal;
    if (eat("(")) {
      value = expression();
      need(")");
    } else if (eat("[")) {
      value = [];
      do {
        value.push(mono(expression()));
        if (value.length > 8) throw Error("resources.scBudget");
      } while (eat(","));
      need("]");
    } else if (eat("-")) value = primary().map((w) => graph.binary("-", c(0), w));
    else if (/^(?:\d|\.\d)/.test(token)) value = [c(number())];
    else if (eat("Done")) {
      need(".");
      need("freeSelf");
      value = [c(2)];
    } else if (eat("Mix")) {
      need("(");
      value = sum(expression());
      need(")");
    } else if (Object.hasOwn(unary, token) && tokens[at + 1]?.text === "(") {
      at++;
      need("(");
      value = unaryOp(token, expression());
      need(")");
    } else if (/^[A-Z]/.test(token)) {
      at++;
      value = ugen(token, index);
    } else {
      const key = identifier();
      value = locals.get(key) ?? fail(index);
    }
    while (eat(".")) {
      const method = peek();
      at++;
      if (method === "sum") {
        if (!value.length) fail();
        value = sum(value);
      } else if (Object.hasOwn(unary, method)) value = unaryOp(method, value);
      else if (["min", "max", "pow"].includes(method)) {
        const [operand] = args([["that", null]]);
        value = expand([value, operand], ([a, b]) => [graph.binary(method, a, b)]);
      } else if (method === "clip") {
        const [low, high] = args([
          ["lo", null],
          ["hi", null],
        ]);
        value = expand([value, low, high], ([v, a, b]) => [
          graph.binary("min", graph.binary("max", v, a), b),
        ]);
      } else fail(at - 1);
    }
    depth--;
    return value;
  }
  function expression(): Signal {
    let value = primary();
    // Binary operators in sclang associate left to right with equal precedence.
    while (["+", "-", "*", "/", "!"].includes(peek())) {
      const op = tokens[at++].text;
      if (op === "!") {
        const n = number();
        if (!Number.isInteger(n) || n < 1 || n > 8) fail();
        value = Array(n).fill(mono(value));
      } else value = expand([value, primary()], ([a, b]) => [graph.binary(op, a, b)]);
    }
    return value;
  }
  while (peek() !== "}") {
    if (eat("var")) {
      do {
        const key = identifier();
        if (locals.has(key)) fail(at - 1);
        locals.set(key, eat("=") ? expression() : [c(0)]);
      } while (eat(","));
    } else if (tokens[at + 1]?.text === "=") {
      const key = identifier();
      if (!locals.has(key)) fail(at - 1);
      need("=");
      locals.set(key, expression());
    } else expression();
    if (!eat(";") && peek() !== "}") fail();
  }
  if (outputs !== 1) fail();
  need("}");
  need(")");
  if (eat(".")) need("add");
  eat(";");
  if (wrapped) {
    need(")");
    eat(";");
  }
  if (peek()) fail();
  graph.bytes("momoUser63"); // Validate the encoded OSC payload budget before accepting a resource.
  return {
    name,
    graph,
    literals, insertAt, hasArguments,
    defaults: Object.fromEntries(controls.map((p) => [p.name, p.value])) as Record<string, number>,
  };
}

const cache = new Map<string, ReturnType<typeof parse>>();
export function compileAuthoredSynth(source: string) {
  const hit = cache.get(source);
  if (hit) return hit;
  const compiled = parse(source);
  if (cache.size >= 32) cache.delete(cache.keys().next().value!);
  cache.set(source, compiled);
  return compiled;
}
