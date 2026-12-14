import {callSpeech,softenCallEdges} from '../src/engines/CallSignalFilter';
const wave=(hz:number,level=6500)=>{
  const b=new Uint8Array(19200),v=new DataView(b.buffer);
  for(let n=0;n<9600;n++) v.setInt16(n*2,Math.round(level*Math.sin(2*Math.PI*hz*n/16000)),true);
  return b;
};
function rms(b:Uint8Array) {
  const v=new DataView(b.buffer,b.byteOffset,b.byteLength); let sum=0;
  for(let i=1600;i<9600;i++)sum+=v.getInt16(i*2,true)**2;
  return Math.sqrt(sum/8000);
}
test.each([35,7600])('reduces out-of-band %i Hz while preserving sample count',hz=>{
  const raw=wave(hz),filtered=callSpeech(raw);
  expect(filtered.length).toEqual(raw.length);
  expect(rms(filtered)/rms(raw)).toBeLessThan(.16);
});
test.each([200,440,1000,3000,4000])('preserves quiet and normal %i Hz speech-band tones',hz=>{
  for(const level of [400,6500]){
    const b=wave(hz,level),f=callSpeech(b);
    expect(rms(f)/rms(b)).toBeGreaterThan(.95);
    expect(rms(f)/rms(b)).toBeLessThan(1.01);
  }
});
test('suppresses DC, has no carry across calls or mute and never mutates the caller buffer',()=>{
  const b=new Uint8Array(19200).fill(22);const before=b.slice();
  expect(callSpeech(b).every(v=>v===0)).toBe(true);
  callSpeech(wave(220));expect(callSpeech(new Uint8Array(19200)).every(v=>v===0)).toBe(true);
  expect(b).toEqual(before);
});
test('decoded clips reach zero at each edge without changing duration or the interior',()=>{
  const b=wave(221);b[0]=90;b[1]=21;
  const f=softenCallEdges(b);
  expect(f.length).toEqual(b.length);
  expect([f[0],f[1],f.at(-2),f.at(-1)]).toEqual([0,0,0,0]);
  expect(f.slice(96,-96)).toEqual(b.slice(96,-96));
  expect(b[0]).toBe(90);
});
