// A rolling window on locally observed, durable offsets. Never use a sender's clock.
export type Sample={at:number;offset:number};
export function observeRate(samples:Sample[],offset:number,now:number) {
  const last=samples[samples.length-1];
  if(!last || offset<last.offset || now<last.at || now-last.at>=15000)return [{at:now,offset}];
  if(offset===last.offset)return samples;
  return [...samples.filter(x=>now-x.at<30000).slice(-24),{at:now,offset}];
}
export function estimate(samples:Sample[],size:number,now:number) {
  const start=samples[0], end=samples[samples.length-1];
  if(!end||!start||end.offset>=size||now<end.at)return '';
  if(now-end.at>=15000)return 'Waiting for progress';
  const elapsed=now-start.at, delta=end.offset-start.offset;
  if(elapsed<1000 || delta<=0 || samples.length<3)return 'Measuring speed…';
  const rate=delta*1000/elapsed,seconds=Math.ceil((size-end.offset)/rate);
  const time=seconds>=3600?Math.floor(seconds/3600)+' h '+Math.floor(seconds%3600/60)+' min':
    seconds>=60?Math.ceil(seconds/60)+' min':seconds+' s';
  const speed=rate>=1048576?(rate/1048576).toFixed(1)+' MiB/s':
    rate>=1024?(rate/1024).toFixed(1)+' KiB/s':Math.max(1,Math.round(rate))+' B/s';
  return speed+' · About '+time+' left';
}
