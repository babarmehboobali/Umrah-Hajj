// Live call PCM is mono signed 16-bit little-endian at 16 kHz. Keep each segment independent
// so neither mute nor a call boundary can leak filter history into the next transmission.
const rate = 16000;
function butterworth(hz:number,highPass:boolean) {
  const w=2*Math.PI*hz/rate, cos=Math.cos(w), alpha=Math.sin(w)/Math.SQRT2;
  const b=(1+(highPass?cos:-cos))/(2*(1+alpha));
  return {b,mid:(highPass?-2:2)*b,a1:-2*cos/(1+alpha),a2:(1-alpha)/(1+alpha)};
}
const rumble=butterworth(95,true),hiss=butterworth(6100,false);
export function callSpeech(pcm:Uint8Array):Uint8Array {
  if (pcm.byteLength<4 || pcm.byteLength%2) return pcm;
  const src=new DataView(pcm.buffer,pcm.byteOffset,pcm.byteLength);
  const result=new Uint8Array(pcm.length),out=new DataView(result.buffer);
  let x1=src.getInt16(0,true),x2=x1,y1=0,y2=0,z1=0,z2=0;
  for(let i=0;i<pcm.length;i+=2) {
    const x=src.getInt16(i,true);
    const y=rumble.b*(x+x2)+rumble.mid*x1-rumble.a1*y1-rumble.a2*y2;
    const z=hiss.b*(y+y2)+hiss.mid*y1-hiss.a1*z1-hiss.a2*z2;
    out.setInt16(i,Math.max(-32768,Math.min(32767,Math.round(z))),true);
    x2=x1;x1=x;y2=y1;y1=y;z2=z1;z1=z;
  }
  return result;
}

// Playback currently opens separate WAV clips. A 3 ms raised cosine at each boundary
// avoids a sudden jump to or from a non-zero sample without adding latency or padding.
export function softenCallEdges(pcm:Uint8Array):Uint8Array {
  if (pcm.length<8 || pcm.length%2) return pcm;
  const result=new Uint8Array(pcm);
  const view=new DataView(result.buffer),width=Math.min(48,Math.floor(pcm.length/4));
  for(let i=0;i<width;i++) {
    const gain=(1-Math.cos(Math.PI*i/(width-1)))/2;
    const a=i*2,b=pcm.length-2-a;
    view.setInt16(a,Math.round(view.getInt16(a,true)*gain),true);
    view.setInt16(b,Math.round(view.getInt16(b,true)*gain),true);
  }
  return result;
}
