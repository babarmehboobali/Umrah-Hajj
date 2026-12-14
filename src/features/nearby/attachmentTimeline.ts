import type { AttachmentView } from './directAttachments';

export type AttachmentRow = { type:'attachment'; key:string; id:string; transfer:AttachmentView };
export function mergeTransfers<T>(messages: readonly T[], transfers: readonly AttachmentView[], at:(row:T)=>number): (T|AttachmentRow)[] {
  const out: (T|AttachmentRow)[] = [];
  const files = transfers.filter(f => !f.removed).slice().sort((x,y)=>y.queuedAt-x.queuedAt);
  let index = 0;
  function insert(f:AttachmentView) {
    const key = 'attachment:' + (f.mine?'me:':'peer:') + f.id;
    out.push({key,id:key,type:'attachment',transfer:f});
  }
  for (const row of messages) {
    while (index < files.length && files[index]!.queuedAt >= at(row)) insert(files[index++]!);
    out.push(row);
  }
  while (index < files.length) insert(files[index++]!);
  return out;
}
export function mediaStatus(item:AttachmentView, ready:boolean) {
  const percent = item.complete ? 100 : Math.max(0,Math.min(99,Math.floor(100*item.offset/item.size)));
  const label = item.hold==='cancel'||item.remote==='cancel'?'Transfer cancelled':
    item.hold==='wait'?'Available to download':item.hold==='pause'?'Paused':
    item.remote==='wait'?'Waiting for recipient':item.remote==='pause'?'Paused by the other person':
    item.complete ? (item.mine?'Delivered':'Received') : !ready ? 'Looking for a secure connection'
    : item.offset > 0 ? (item.mine ? 'Confirmed' : 'Receiving')
    : item.handoff==='data' ? 'Transferring' : item.handoff==='offer' ? 'Waiting for acceptance'
    : item.mine ? 'Queued to send' : 'Waiting for file';
  return {percent,label};
}
