import { BASIC_SYNTH } from './synthesizers';
import { SC_ENGINE } from './supercollider/program';
import { NOTE_EXPRESSION_SCHEMA } from './noteExpression';
export const RESOURCE_SCHEMA = {
  schema:'momo.sound-resource/v1',
  fields:{id:'stable resource ID (letters, digits and hyphens, <=120)',version:'positive integer',name:'resource name, <=120',
    kind:'recording | synth | instrument | sound',category:'category name or known category key',description:'<=2000 characters',preview:'<=160 waveform values in [-1,1]',payload:'complete portable definition or native project'},
  recording:{schema:'momo.recording/v1',asset:'one portable SampleAsset',rootMidi:'0..127 for original pitch; null keeps original speed',tuneCents:0,gainDb:0,releaseSeconds:0.15,loop:'optional verified source-frame loop'},
  synth:{...BASIC_SYNTH,algorithm:'expression-v1',program:{expression:'sin(2*pi*phase + amount*sin(4*pi*phase))',parameters:[{variable:'amount',name:'Brightness',min:0,max:2,step:0.01,default:0.5}]}},
  superCollider:{algorithm:'supercollider-v1',engine:SC_ENGINE,read:'Look up a catalog ID with sound_resources. An authored synth stores its SynthDef source and control ranges in payload.scProgram. Instrument synths live in payload.instrument.regions.'},
  expression:{variables:['t','phase','frequency','duration','velocity','pi'],functions:['sin','cos','tanh','abs','exp','sqrt','floor','fract','min','max','pow','clamp','noise'],
    syntax:'Numeric literals, + - * /, parentheses, declared parameters. noise() is seeded. No assignments, loops, properties or JavaScript.',limits:'2048 characters, 256 tokens, 128 operations, depth 16, 16 parameters. Finite output clamped to [-1,1]. Render operations are budgeted.'},
  instrument:{schema:'momo.instrument/v1',instrument:{id:'unique ID',name:'Instrument name',keyRange:'optional {low,high} intended MIDI range, 0..127, containing all mapped keys; gaps allowed',
    performance:'optional {kind,pads?,settings?}. Pitched instruments can declare kind pitch and settings.chordAction as strum, sequential-strike, sequential-pluck or arpeggiate when supported. Omit the action for ordinary note editing. For drums, declare 1..128 pads with unique id and MIDI, name and optional {zh,en} names. Each region maps to one declared pad MIDI. Pads may await a source. Mode-specific settings are a JSON object limited to 16 KiB, depth 8, and 1024 values.',
    regions:[{
    id:'region ID',assetId:'recording asset ID, or empty string with synth',rootMidi:60,keyLow:48,keyHigh:72,velocityLow:1,velocityHigh:127,
    articulation:'sustain',roundRobin:0,playbackGroup:'optional ID preserving alternating takes across different source pitches; key and velocity ranges must still match',tuneCents:0,gainDb:0,releaseSeconds:0.15,
    synth:'optional complete synth definition snapshot',synthValues:'optional parameter values within declared ranges',
    fixedPitch:'optional boolean. When true, a recording uses its original speed and a synth uses its authored frequency, with tuneCents applied.',
    playback:'optional gate (default) or one-shot. A one-shot ignores note length; recordings play their natural tail and synths use releaseSeconds.',
  }]},assets:'portable SampleAsset map; only recordings, never local paths'},
  noteEvent:{expression:NOTE_EXPRESSION_SCHEMA,performanceData:'optional mode-specific JSON object for a single action, limited to 2 KiB UTF-8, depth 6 and 128 values. Store shared instrument settings on instrument.performance.settings.'},
  catalog:{factory:'Bundled sounds plus enabled, loaded subscriptions',local:'Resources in the connected folder',versions:'My versions in this browser',lookup:'Read resourceId in the same scope. Use the returned catalog ID for sound_edit insert.soundId.'},
  storage:'Portable .sfresource and .soundforge ZIP packages include their dependencies. The local folder and browser-saved versions are separate stores. Project instances retain independent snapshots.',
};
