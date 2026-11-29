// Run with sclang 3.14.1. Compiled graphs are embedded by tools/compile-sc-voices.mjs.
var directory = thisProcess.nowExecutingPath.dirname;
var output = "MOMO_SC_DEF_DIR".getenv;
if(output.isNil, { "Missing MOMO_SC_DEF_DIR".error; 1.exit; });
["SteelTongue.scd", "BambooDizi.scd"].do { |file|
    thisProcess.interpreter.executeFile(directory +/+ file).writeDefFile(output);
};
thisProcess.interpreter.executeFile(directory +/+ "GameEffects.scd").do { |def| def.writeDefFile(output) };
0.exit;
