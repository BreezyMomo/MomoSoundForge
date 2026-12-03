import {createHash} from 'node:crypto';
import {describe, expect, it} from 'vitest';
import {createTrack} from '../src/createTrack';
import {encodeWav, renderProject} from '../src/engine';
import {makeProject, patchLayer} from '../src/model';
import {packProject, unpackProject} from '../src/resourcePackage';

describe('water players', () => {
  for (const [type, expected] of [
    ['waterDrop','e63afa13c2b19f12f25e9d3aecfebf396210272053d96522030a51d80d7cf1fc'],
    ['waterBubbles','8b51f4588a3b105d576bd589c4b55b55721cb5298869f1ad85391fbe6bef7fe7'],
  ] as const) {
    it(type+' reproduces the approved 48 kHz study after reopening', async () => {
      const {root}=createTrack({...makeProject('water'),duration:0.1},[],type,'water');
      const reopened=await unpackProject(await packProject(root));
      const hash=(project:typeof root)=>createHash('sha256').update(new Uint8Array(encodeWav(renderProject(project)))).digest('hex');
      expect(hash(reopened)).toBe(expected);
      const water={radiusMm:3,density:13};
      expect(hash({...root,inputs:[patchLayer(root.inputs[0],{player:{water}})]})).not.toBe(expected);
      expect(()=>patchLayer(root.inputs[0],{player:{water:{...water,density:50000}}})).toThrow();
    });
  }
});
