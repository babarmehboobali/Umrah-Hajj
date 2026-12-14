export function discardVoice(rtl:boolean,dx:number):boolean{
  return (rtl?dx:-dx)>90;
}
