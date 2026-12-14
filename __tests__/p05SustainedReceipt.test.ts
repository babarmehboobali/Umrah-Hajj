import { FriendLaneGuard, InFlightFrameInspection, PublicIngressGuard } from '@/features/nearby/nearbyPolicy';

// Synthetic local inputs only. This suite exercises the application's real budget
// counters without opening sockets or treating admission as endpoint authentication.
describe.each([64,128,256,512])('bounded receipt load of %i', count => {
  it('retains pending receipt work throughout a burst and admits a fresh retry after the window', async () => {
    const courier = new PublicIngressGuard();
    const publicRoom = new PublicIngressGuard();
    const classic = new FriendLaneGuard();
    const inspect = new InFlightFrameInspection(90);
    const arrivalCount = {courierOpened:0,courierLimited:0,copiesShared:0,samePathSuppressed:0,classicOpened:0,classicLimited:0,ordinaryAccepted:0};
    const start = 1_000_000;
    const pending = new Set<number>();
    for (let i=0;i<count;i++) {
      const at = start + i%2000;
      const neighbour = 'local-synthetic-peer';
      const key = `scope-1:sample-${i}`;
      const origin = 1000+i;
      const open = async () => true;
      const first = inspect.inspect(key,'nearby:token-1',() => courier.accept(neighbour,origin,at),open);
      const lan = inspect.inspect(key,'lan_udp',() => courier.accept(neighbour,origin,at),open);
      const repeat = inspect.inspect(key,'nearby:token-1',() => courier.accept(neighbour,origin,at),open);
      if (first) {
        arrivalCount.courierOpened++;
        if (lan===first) arrivalCount.copiesShared++;
        if (repeat===null) arrivalCount.samePathSuppressed++;
        await first;
      } else {
        arrivalCount.courierLimited++;
        pending.add(i);
      }
      if (publicRoom.accept(neighbour,origin,at)) arrivalCount.ordinaryAccepted++;
      else if (classic.mayInspect(neighbour,at)) arrivalCount.classicOpened++;
      else arrivalCount.classicLimited++;
      // The simulated receiver never counts proof, persistence, or delivery from a budget result.
    }
    expect(arrivalCount.courierOpened).toBe(30);
    expect(arrivalCount.ordinaryAccepted).toBe(30);
    expect(arrivalCount.classicOpened).toBe(Math.min(count-30,90));
    expect(arrivalCount.copiesShared).toBe(30);
    expect(arrivalCount.samePathSuppressed).toBe(30);
    expect(pending.size).toBe(count-30);
    const attempts = pending.size;
    const scratch = new Set<number>();
    let controlAdmitted = 0;
    let recoveryCopies = 0;
    for (let now=start+61_000; pending.size && now<start+3_200_000; now+=6000) {
      // Continued ordinary controls have their own existing budget.
      if (publicRoom.accept('background-control',7000,now)) controlAdmitted++;
      const id = pending.values().next().value!;
      if (scratch.has(id)) throw new Error('Unexpected repeat selection after admission');
      if (courier.accept('local-synthetic-peer',1600+id,now)) {
        scratch.add(id);
        pending.delete(id);
        recoveryCopies++;
      }
    }
    expect(pending.size).toBe(0);
    expect(scratch.size).toBe(attempts);
    expect(controlAdmitted).toBe(recoveryCopies);
    process.stdout.write(`P05_LOAD ${JSON.stringify({count,...arrivalCount,recoveryCopies,controlAdmitted,pacingMs:6000,durableDelivery:false})}\n`);
  });
});
