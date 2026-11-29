// One-shot game cues. All time envelopes follow the requested source length.
[
    SynthDef(\uiConfirm, { |out=0, amp=0.5, freq=530, life=0.14, color=0.5|
        var edge = color.clip(0,1), u = Line.ar(0,1,life,doneAction:2);
        var pitch = freq * (1 + (0.21 * (1 - exp(u * -13))));
        var attack = 0.13 - (edge * 0.114);
        var env = EnvGen.ar(Env.perc(attack, 1-attack, 1, -4), timeScale:life);
        var tone = SinOsc.ar(pitch) + (SinOsc.ar(pitch*2) * (0.06 + (edge*0.40)) * exp(u * -7))
            + (SinOsc.ar(pitch*3.02) * edge.squared * 0.34 * exp(u * -12));
        OffsetOut.ar(out, Pan2.ar(tone * env * amp * 0.74));
    }),
    SynthDef(\coinPickup, { |out=0, amp=0.5, freq=1580, life=0.43|
        var u = Line.ar(0,1,life,doneAction:2);
        // Two contacts of the same metal disc; partials die away at different rates.
        var delay = life.min(0.30) * 0.17;
        var first = (SinOsc.ar(freq*0.76) + (SinOsc.ar(freq*1.91)*0.34)) *
            EnvGen.ar(Env.perc(0.001,0.048,1,-5));
        var ring = Mix(SinOsc.ar(freq * [1, 1.48, 2.57, 3.82]) *
            exp(u * [-5.2,-7,-11,-18]) * [0.85,0.36,0.28,0.10]);
        var env = EnvGen.ar(Env([0,0,1,1,0],[delay,0.001,(life-delay-0.009).max(0.001),0.008]));
        OffsetOut.ar(out, Pan2.ar(((first*0.53) + (ring*env)) * amp * 0.72));
    }),
    SynthDef(\arcadeJump, { |out=0, amp=0.5, freq=215, endFreq=620, life=0.25|
        var u = Line.ar(0,1,life,doneAction:2);
        var pitch = freq * (endFreq/freq).pow(u * (2-u));
        var tone = LFTri.ar(pitch) + (SinOsc.ar(pitch*2) * 0.19 * (1-u));
        var env = EnvGen.ar(Env([0,1,0.72,0],[0.025,0.45,0.525],[0,-1,-3]),timeScale:life);
        OffsetOut.ar(out, Pan2.ar(tone * env * amp * 0.91));
    }),
    SynthDef(\airSwipe, { |out=0, amp=0.5, freq=820, life=0.29, seed=2048|
        var u = Line.ar(0,1,life,doneAction:2);
        var noise = Hasher.ar(Phasor.ar(0,1,0,1048576) + seed);
        var path = EnvGen.ar(Env([0.42,3.8,0.52],[0.62,0.38],[1,-3]),timeScale:life);
        var wind = BPF.ar(noise, (freq*path).clip(80,9000), 0.68);
        var air = BPF.ar(noise, (freq*path*1.9).clip(100,11000), 0.45);
        var env = EnvGen.ar(Env([0,0.2,1,0],[0.36,0.25,0.39],[1,2,-3]),timeScale:life);
        OffsetOut.ar(out, Pan2.ar((wind + (air*0.37)) * env * amp * 2.35, (u-0.5)*0.57));
    }),
    SynthDef(\portalOpen, { |out=0, amp=0.5, freq=142, life=1.12, seed=2048|
        var u = Line.ar(0,1,life,doneAction:2);
        var pitch = freq * (1 + (0.45*u.squared));
        var mod = SinOsc.ar(pitch*1.5) * (0.2 + (2.3*u));
        var hum = SinOsc.ar(pitch,mod) + (SinOsc.ar(pitch*1.506,mod)*0.40);
        var noise = Hasher.ar(Phasor.ar(0,1,0,1048576) + seed);
        var air = BPF.ar(noise, 320 + (u.squared * 2600), 0.5);
        var bloom = EnvGen.ar(Env([0,0,1,0],[0.69,0.035,0.275],[0,0,-3]),timeScale:life);
        var body = EnvGen.ar(Env([0,0.18,0.8,0.27,0],[0.16,0.53,0.07,0.24],[2,1,-2,-4]),timeScale:life);
        var shimmer = SinOsc.ar(freq * [3,4.5,6.01], 0, [0.38,0.22,0.09]).sum;
        OffsetOut.ar(out, Pan2.ar(((hum*0.68 + air)*body + (shimmer*bloom)) * amp * 0.88));
    }),
    SynthDef(\uiFocus, { |out=0, amp=0.5, freq=810, life=0.10, color=0.5, seed=2048|
        var edge = color.clip(0,1), u = Line.ar(0,1,life,doneAction:2);
        var contact = SinOsc.ar(freq * (0.78 + (0.22 * exp(u * -18))));
        var noise = Hasher.ar(Phasor.ar(0,1,0,1048576) + seed);
        var tick = BPF.ar(noise, freq * (2.4 + (edge * 2.2)), 0.55);
        var env = EnvGen.ar(Env.perc(0.022,0.978,1,-10),timeScale:life);
        OffsetOut.ar(out, Pan2.ar((contact + (tick * edge * 2.2)) * env * amp * 0.58));
    }),
    SynthDef(\uiBack, { |out=0, amp=0.5, freq=570, life=0.24|
        // A short high note gives way to a softer, lower landing.
        var pitch = EnvGen.ar(Env([1,1,0.72,0.72],[0.28,0.07,0.65],-2),timeScale:life) * freq;
        var env = EnvGen.ar(Env([0,1,0,0,0.82,0],[0.025,0.25,0.065,0.035,0.625],
            [0,-3,0,0,-4]),timeScale:life,doneAction:2);
        var tone = SinOsc.ar(pitch) + (SinOsc.ar(pitch*2) * 0.14);
        OffsetOut.ar(out, Pan2.ar(tone * env * amp * 0.79));
    }),
    SynthDef(\uiReject, { |out=0, amp=0.5, freq=196, life=0.24, color=0.5|
        var edge = color.clip(0,1);
        var env = EnvGen.ar(Env([0,1,0.8,0,0,1,0.76,0],[0.024,0.17,0.15,0.15,0.026,0.20,0.28],
            [0,-1,-3,0,0,-1,-4]),timeScale:life,doneAction:2);
        var rough = SinOsc.ar(freq * 1.47) * (0.10 + (edge * 1.65));
        var thud = SinOsc.ar(freq, rough) + (SinOsc.ar(freq*3, rough) * edge * 0.26);
        OffsetOut.ar(out, Pan2.ar(thud * env * amp * 0.80));
    }),
    SynthDef(\energyAbsorb, { |out=0, amp=0.5, freq=705, life=0.62|
        // Three strands speed up and meet on one pitch before the release.
        var u = Line.ar(0,1,life,doneAction:2), spread = (1 - (u/0.75)).max(0).squared;
        var pitch = freq * (1 - (spread * [0.77,0.49,0.20]));
        var pulse = SinOsc.ar(4 + (u.squared*24)) * 0.27 + 0.73;
        var strands = Mix(SinOsc.ar(pitch) * [0.42,0.29,0.18]) * pulse;
        var swell = EnvGen.ar(Env([0,0.63,1,0],[0.36,0.34,0.075],[2,1,-2]),timeScale:life);
        var seal = EnvGen.ar(Env([0,0,1,0],[0.70,0.035,0.265],[0,0,-4]),timeScale:life);
        var ring = SinOsc.ar(freq) + (SinOsc.ar(freq*2.01) * 0.24);
        OffsetOut.ar(out, Pan2.ar(((strands*swell) + (ring*seal*0.75)) * amp * 0.83));
    }),
    SynthDef(\energyBolt, { |out=0, amp=0.5, freq=980, life=0.26, color=0.5|
        var edge = color.clip(0,1), u = Line.ar(0,1,life,doneAction:2);
        var pitch = freq * (0.12 + (0.90 * exp(u * -6.3)));
        var charge = SinOsc.ar(pitch * 2.32) * (0.14 + (edge * 3.2)) * exp(u * -5);
        var spark = SinOsc.ar(pitch * 4.1) * edge * 0.28 * exp(u * -21);
        var env = EnvGen.ar(Env.perc(0.012,0.988,1,-3.5),timeScale:life);
        OffsetOut.ar(out, Pan2.ar((SinOsc.ar(pitch,charge) + spark) * env * amp * 0.85));
    }),
    SynthDef(\metalParry, { |out=0, amp=0.5, freq=670, life=0.36, seed=2048|
        var u = Line.ar(0,1,life,doneAction:2);
        var noise = Hasher.ar(Phasor.ar(0,1,0,1048576) + seed);
        var contact = BPF.ar(noise,3400,0.72) * EnvGen.ar(Env.perc(0.001,0.024,1,-5));
        var modes = Mix(SinOsc.ar(freq * [0.81,1.37,2.71,4.18,5.86])
            * exp(u * [-10,-4.6,-5.7,-9,-16]) * [0.23,0.48,0.33,0.23,0.13]);
        var env = EnvGen.ar(Env([0,1,1,0],[0.001,(life-0.011).max(0.001),0.010]));
        OffsetOut.ar(out, Pan2.ar(((modes*env) + (contact*1.10)) * amp * 0.87));
    })
]
