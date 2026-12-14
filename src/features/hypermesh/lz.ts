/** RM-LZ1, deterministic lossless block codec. Bounded output, no native dependencies.
 * Tokens 0..127: literal count + 1; 128..254: match count + 3 - 128;
 * 255: 16-bit extra count + 130; matches have 16-bit nonzero backward distance.
 * Only used inside authenticated friend media. Not a substitute for encryption. */
export const MAX_LZ_BYTES = 16 * 1024 * 1024;
export function compressLz(input: Uint8Array): Uint8Array {
  if(input.length>MAX_LZ_BYTES)throw Error('input limit');
  const table=new Int32Array(65536);table.fill(-1);
  const out=new Uint8Array(input.length+Math.ceil(input.length/128)+8);let o=0,i=0,start=0;
  const literals=(end:number)=>{while(start<end){const n=Math.min(128,end-start);out[o++]=n-1;out.set(input.subarray(start,start+n),o);o+=n;start+=n;}};
  const key=(p:number)=>((input[p]!*251+input[p+1]!*31+input[p+2]!)*2654435761>>>16)&65535;
  while(i+2<input.length){const h=key(i),p=table[h]!;table[h]=i;let n=0;const d=i-p;
    if(p>=0&&d<=65535&&input[p]===input[i]&&input[p+1]===input[i+1]&&input[p+2]===input[i+2]){
      const max=Math.min(65665,input.length-i);n=3;while(n<max&&input[p+n]===input[i+n])n++;
    }
    // A three-byte match is not beneficial; prefer literals for very short matches.
    if(n<4){i++;continue;}
    literals(i);if(n<130)out[o++]=128+n-3;else{out[o++]=255;const e=n-130;out[o++]=e>>>8;out[o++]=e&255;}out[o++]=d>>>8;out[o++]=d&255;
    const end=i+n;for(let j=i+1;j<end&&j+2<input.length;j++)table[key(j)]=j;i=end;start=i;
  }
  literals(input.length);return out.slice(0,o);
}
export function decompressLz(input:Uint8Array,expected:number,max=MAX_LZ_BYTES):Uint8Array {
  if(!Number.isSafeInteger(expected)||expected<0||expected>max||expected>MAX_LZ_BYTES||input.length>MAX_LZ_BYTES+Math.ceil(MAX_LZ_BYTES/128)+8)throw Error('output limit');
  const out=new Uint8Array(expected);let i=0,o=0;
  const read=()=>{if(i>=input.length)throw Error('truncated codec');return input[i++]!;};
  while(i<input.length){const t=read();if(t<128){const n=t+1;if(n>input.length-i||n>expected-o)throw Error('literal limit');out.set(input.subarray(i,i+n),o);i+=n;o+=n;}else{const n=t===255?130+read()*256+read():t-128+3;const d=read()*256+read();if(!d||d>o||n>expected-o)throw Error('match limit');for(let j=0;j<n;j++,o++)out[o]=out[o-d]!;}}
  if(o!==expected)throw Error('length mismatch');return out;
}
