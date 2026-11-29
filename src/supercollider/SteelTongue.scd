(
// Steel tongue drum. Boot the server (s.boot), then evaluate this block.
// Examples:
// Synth(\steelTongue, [\freq, 62.midicps, \strength, 0.35]);
// Synth(\steelTongue, [\freq, 62.midicps, \strength, 0.78]);
// Each hit rings by itself. damp: 0 = open, 1 = palm-muted; pan: -1 ... 1.
var def = SynthDef(\steelTongue, {
    |out=0, freq=293.665, strength=0.55, damp=0.08, pan=0, amp=0.48, touch=0.5, gate=1, release=0.12, life=5.6, sweepRatio=1, sweepTime=1|
    var f, v, damping, contact, blow, edge, ring, centre, overtone, metal;
    var shell, rim, grit, tap, bloom, leftRight, level;
    f = (freq * XLine.kr(1,sweepRatio,sweepTime)).clip(70,1500);
    v = strength.clip(0,1);
    damping = damp.clip(0,1);
    level = v.pow(1.08) * amp;
    // A rubber mallet transfers force over a finite contact time. A firmer
    // stroke has a shorter pulse, which excites more of the upper modes.
    contact = (0.00255 - (v * 0.00169)) * (293.665/f).pow(0.27).clip(0.70,1.25);
    blow = EnvGen.ar(Env.sine(contact,1)) * (2 / (contact * SampleRate.ir));
    edge = Impulse.ar(0);
    ring = (3.85 * (293.665/f).pow(0.28)).clip(2.5,5.4) * (1 - (0.83*damping));
    centre = Ringz.ar(blow, f, ring);
    bloom = Ringz.ar(blow, f * (1.0020 + (touch*0.0008)), ring * 0.75) * 0.14;
    overtone = Ringz.ar(blow, f*2.003, ring*0.54) * (0.26 + (0.22*v))
        + (Ringz.ar(blow, f*2.96, ring*0.31) * (0.042 + (0.087*v.squared)));
    metal = Ringz.ar(edge, (f*4.19).min(15000), ring*0.16) * (0.009 + (0.078*v.squared))
        + (Ringz.ar(edge, (f*6.34).min(17000), ring*0.09) * (0.004 + (0.052*v.squared)));
    // The air cavity and steel shell respond to every tongue on the same drum.
    shell = Ringz.ar(blow, 136, 0.23) * 0.16
        + (Ringz.ar(blow, 219, 0.18) * 0.11)
        + (Ringz.ar(blow, 478, 0.16) * 0.065);
    grit = Hasher.ar(Phasor.ar(0,1,0,65536) + 1009 + (touch*1700).round);
    tap = BPF.ar(grit, 850 + (v*1250), 0.78) * EnvGen.ar(Env.perc(0.0016,0.028,1,-4))
        * (0.024 + (v*0.066));
    rim = bloom + overtone + metal;
    leftRight = Pan2.ar(centre + shell + tap,pan) + Pan2.ar(rim,(pan*0.75)+0.07);
    leftRight = leftRight * EnvGen.kr(Env.asr(0,1,release),gate,doneAction:2);
    leftRight = leftRight * EnvGen.kr(Env.linen(0,(life-0.02).max(0),0.02),doneAction:2);
    OffsetOut.ar(out, HPF.ar(LeakDC.ar(leftRight),38) * level);
});
if(Server.default.serverRunning, { def.add });
def
)
