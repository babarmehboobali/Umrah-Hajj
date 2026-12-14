// Separate one-hop media sessions. This does not grant a Nearby connection proof,
// mark a contact online, authorize calls, change text routes or grant relay rights.
const nonce=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const lifetime=120_000;
type State={mine:string; other?:string; at:number; probe?:number; answered?:number; via?:string};
export type LocalOpen = {reply?:{challenge:string;echo:string}; reset?:true; verified?:true; message?:unknown};
export type LocalPacket = {v:'local-media-1';from:string;to:string;at:number;challenge:string;echo?:string;message?:unknown};
export class LocalMediaSessions {
  private states=new Map<string,State>();
  constructor(private random:()=>string){}
  private current(scope:string,now:number,create=false) {
    for(const [k,s] of this.states) if(now<s.at || now-s.at>=lifetime)this.states.delete(k);
    let s=this.states.get(scope);
    if(!s && create && scope && this.states.size<16) {
      const mine=this.random();
      if(!nonce.test(mine))return;
      s={mine,at:now};
      this.states.set(scope,s);
    }
    return s;
  }
  probe(scope:string,now:number) {
    const s=this.current(scope,now,true);
    if(!s || s.other || (s.probe!==undefined && now-s.probe<10_000))return;
    s.probe=now;
    return {challenge:s.mine};
  }
  route(scope:string,now:number) {
    const s=this.current(scope,now);
    if(!s?.other)return;
    return {local:true as const,token:'local:'+s.mine,binding:s.other,typedAttachments:1 as const,attachments:1 as const,via:s.via};
  }
  // Called only after both the private recipient box and the stored friend's authenticated seal opened.
  open(scope:string,me:string,peer:string,p:LocalPacket,now:number,via:string):LocalOpen|undefined {
    if(!p || p.v!=='local-media-1' || p.from!==peer || p.to!==me || !me || me===peer ||
       !Number.isSafeInteger(p.at) || Math.abs(now-p.at)>30_000 || typeof p.challenge!=='string' ||
       !nonce.test(p.challenge) || !['nearby','lan_udp','ble','bt_classic','wifi_direct','wifi_aware'].includes(via))return;
    const request=p.echo===undefined && p.message===undefined;
    let s=this.current(scope,now,request);
    if(!s || s.mine===p.challenge)return;
    let reset=false;
    if(request && s.other && s.other!==p.challenge) {
      // QA18 resync: a peer only probes while it holds no bound session. A fresh, authenticated probe with a
      // nonce other than the one we are bound to proves the peer started over (its session expired first),
      // so our binding can never verify again. Start a new one instead of refusing the peer until ours
      // expires (up to 120 s of silently dropped ranges). The same nonce (a crossed probe) changes nothing.
      this.states.delete(scope);
      s=this.current(scope,now,true);
      if(!s || s.mine===p.challenge)return;
      reset=true;
    }
    if(request) {
      if(!reset && s.answered!==undefined && now-s.answered<1500)return;
      s.answered=now;
      return {reply:{challenge:s.mine,echo:p.challenge},...(reset?{reset:true as const}:{})};
    }
    if(p.echo!==s.mine || (s.other && s.other!==p.challenge) ||
       (s.probe===undefined && s.answered===undefined))return;
    if(!s.other && p.message!==undefined && s.answered===undefined)return;
    if(!s.other && p.message===undefined && s.probe===undefined)return;
    s.other=p.challenge;
    s.via=via;
    return {verified:true as const,message:p.message};
  }
}
