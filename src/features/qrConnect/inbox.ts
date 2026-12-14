let pending:string|null=null;
let change=0;
const listeners=new Set<()=>void>();
export function wakeQr(value:string|null){pending=value && value.length<=8192 ? value:null;change++;listeners.forEach(fn=>fn());}
export function takeQr(){const value=pending;pending=null;return value;}
export function qrRevision(){return change;}
export function subscribeQr(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn);};}
export function isQrEntry(url:string):boolean {
  return /^(?:umrah:\/\/u\/|smartpath-invite:\/\/group\/|(?:roammesh|umrahoffline)(?:-qa)?:\/\/expo-sharing(?:[/?#]|$))/i.test(url);
}

// A newly delivered intent can refer to exactly the same URI as the last intent.
export function mayClearShare(handledRevision:number, handledValue:string, currentValues:string[]):boolean {
  return qrRevision() === handledRevision && currentValues.length === 1 && currentValues[0] === handledValue;
}
