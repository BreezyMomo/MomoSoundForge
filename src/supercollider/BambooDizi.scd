(
// Bamboo transverse flute, with an approximate dimo buzz. No samples.
// Boot the server with s.boot, then evaluate this block.
// x = Synth(\bambooDizi, [\freq, 74.midicps, \pressure, 0.52]);
// x.set(\freq, 76.midicps);   // change fingers on the same breath
// x.set(\gate, 0);
var definition = SynthDef(\bambooDizi, {
    |out=0, freq=587.33, gate=1, pressure=0.57, tongue=0.6, vibrato=0.62,
     membrane=0.63, glide=0.034, amp=0.33, pan=0, seed=1701, release=0.17, sweepRatio=1, sweepTime=1|
    var p, t, f, noise, drift, pitchIn, vibIn, wobble, rate, hz, phase;
    var pressureShape, bodyEnv, airEnv, puff, core, upper, air, buzz, contact, pipe, sound;
    p = Lag.kr(pressure.clip(0.08,1),0.09);
    t = tongue.clip(0,1);
    f = Lag.kr((freq * XLine.kr(1,sweepRatio,sweepTime)).clip(140,1550),glide.clip(0.005,0.2));
    noise = Hasher.ar(Phasor.ar(0,1,0,1048576) + seed.round);
    drift = LPF.ar(LPF.ar(noise,12),9);
    pitchIn = EnvGen.kr(Env([-0.21,0.026,0],[0.068,0.11],[-1,-2]));
    vibIn = EnvGen.kr(Env([0,0,1],[0.27,0.53],[0,1.3]));
    rate = SinOsc.kr(0.49,seed*0.0013).range(4.65,5.52);
    wobble = SinOsc.kr(rate,0.21);
    hz = f * (pitchIn + (vibIn * wobble * vibrato * 0.215)
        + (drift * 0.52) + (SinOsc.kr(0.83,0.8)*0.018)).midiratio;
    phase = Phasor.ar(0,hz*SampleDur.ir,0,1) * 2pi;
    bodyEnv = EnvGen.kr(Env.asr(0.021+((1-t)*0.064),1,release,[-1,-3.4]),gate,doneAction:2);
    airEnv = EnvGen.kr(Env.asr(0.008,1,release*0.78,[-1,-3]),gate);
    puff = EnvGen.ar(Env.perc(0.006,0.102,1,-2.8));
    pressureShape = (1+(vibIn*wobble*vibrato*0.045)+(SinOsc.kr(0.69,0.1)*0.018)
        +(drift*0.46)) * (0.43+(p*0.70));
    core = phase.sin + ((phase*2+0.28).sin * (0.085 + (p.squared*0.28)));
    upper = ((phase*3+0.07).sin*(0.045+(p.squared*0.16)))
        + ((phase*4+0.66).sin*(0.021+(p.squared*0.078)));
    // An asymmetric response adds a little bright, reed-like membrane vibration.
    contact = (((phase.sin + (noise*0.021) - (0.48-(p*0.16))).max(0))*4.4).tanh;
    buzz = (BPF.ar(contact,2670,0.85)*0.77) + (HPF.ar(contact,1960)*0.33);
    pipe = (core + (upper*Lag.kr(bodyEnv,0.032)) + (buzz*membrane*(0.25+p))) * bodyEnv;
    air = (BPF.ar(noise,(f*1.2)+970,0.70)*0.22)
        + (BPF.ar(noise,4800,0.73)*0.13);
    air = air * ((0.34 + (p*0.39)) + (puff*(0.8+(t*0.95)))) * airEnv;
    sound = HPF.ar(LeakDC.ar((pipe*pressureShape)+air),85);
    OffsetOut.ar(out,Pan2.ar(sound*amp,pan));
});
if(Server.default.serverRunning,{definition.add});
definition
)
