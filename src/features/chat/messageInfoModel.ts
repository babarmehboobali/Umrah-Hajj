/**
 * B3.4 task D (device defect (b)): the Message info lists (Read by / Delivered to / Waiting for), kept pure so they can
 * be tested. A receipt is the only proof that a member got the message:
 * - Read by: a read receipt; Delivered to: a delivery ack.
 * - Waiting for: every other member it is meant for without a receipt. A group message is meant for every known member
 *   of the group (the roster), not only the members it was queued for when it was sent; a private message for its one
 *   recipient.
 * - allReached: someone was reached and no one is waiting. An empty waiting list alone never means 'All members reached'.
 */
export interface InfoMessage {
  id: string;
  senderId: number;
  timestampMs: number;
  /** A private message's recipient (undefined: the group). */
  toId?: number;
}

export interface InfoBuckets<P> {
  readList: { member: P; ts: number }[];
  deliveredList: { member: P; ts?: number }[];
  waitingList: P[];
  allReached: boolean;
}

export function messageInfoBuckets<P extends { memberId: number }>(input: {
  message: InfoMessage;
  /** The known members of the group (the roster this phone has). */
  members: readonly P[];
  myId: number;
  readAt: Readonly<Record<number, number>>;
  readIds: readonly number[];
  acked: readonly number[];
  /** The members the message was queued for (its delivery record). */
  recipients: readonly number[];
  person: (id: number) => P;
}): InfoBuckets<P> {
  const { message, members, myId, readAt, person } = input;
  const readList: InfoBuckets<P>['readList'] = [];
  const deliveredList: InfoBuckets<P>['deliveredList'] = [];
  const waitingList: P[] = [];
  const readIds = new Set(input.readIds);
  const acked = new Set(input.acked);
  const isPrivate = message.toId !== undefined && message.toId !== null;
  const meantFor = new Set<number>(input.recipients);
  if (isPrivate) meantFor.add(message.toId as number);
  else for (const m of members) meantFor.add(m.memberId);
  const seen = new Set<number>();
  const consider = (id: number) => {
    if (id === myId || id === message.senderId || seen.has(id)) return;
    seen.add(id);
    const readTs = readAt[id];
    if (typeof readTs === 'number' && readTs > 0) readList.push({ member: person(id), ts: readTs });
    else if (readIds.has(id)) readList.push({ member: person(id), ts: message.timestampMs });
    else if (acked.has(id)) deliveredList.push({ member: person(id) });
    else if (meantFor.has(id)) waitingList.push(person(id));
  };
  for (const m of members) consider(m.memberId);
  for (const id of Object.keys(readAt)) consider(Number(id));
  for (const id of readIds) consider(id);
  for (const id of acked) consider(id);
  for (const id of meantFor) consider(id);
  const allReached = waitingList.length === 0 && readList.length + deliveredList.length > 0;
  return { readList, deliveredList, waitingList, allReached };
}
