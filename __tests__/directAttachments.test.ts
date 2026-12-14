import { DIRECT_ATTACHMENT_MAX, DirectAttachments, type Context, type Control, type Item, type TransferIo } from '../src/features/nearby/directAttachments';

const epoch = 1_700_000_000_000;
const senderId = 'sender', receiverId = 'receiver';
const id = '9eff3d36-4871-4e73-885f-3fdba3ef89d6';
const id2 = 'f7ad3c79-4021-4b30-b670-08bbd563f385';

function endpoints(files = true) {
  let clock = epoch;
  let serial = 100;
  let network = true;
  let battery = true;
  let route = 1;
  let failFile = false;
  let refuseOnce: Control['k'] | undefined;
  let typed = true;
  let senderRouteScope: string | undefined;
  const sought: string[] = [];
  const deadlines: number[] = [];
  const revalidations: string[] = [];
  const records = [new Map<string,string>(), new Map<string,string>()];
  let failNextRead: ((key: string) => boolean) | undefined;
  let failNextWrite: ((key: string, value: string) => boolean) | undefined;
  const staged = new Map<string,{data:Control; from:number}>();
  const expected = new Set<string>();
  type Packet = {to:number; message:Control; path:Context; file?:string};
  const mailbox: Packet[] = [];
  const nativeSizes: number[] = [];
  const ranges: number[] = [];
  const sent: { message: Control; file: boolean }[] = [];
  const context = (side:number, enableFile=files): Context => ({
    peer:side === 0 ? receiverId : senderId,
    scope:side === 0 ? senderRouteScope ?? 'alice-private-key,bob-peer-key' : 'bob-private-key,alice-peer-key',
    path:{binding:'binding' + route,token:side + '/token/' + route,
      ...(enableFile ? {files:true} : {}), ...(typed ? {typedAttachments:1} : {})},
  });
  function make(side:number) {
    const store = records[side]!;
    const other = 1 - side;
    const io: TransferIo = {
      now:() => clock,
      get:async k => {
        if (failNextRead?.(k)) {
          failNextRead = undefined;
          throw new Error('Encrypted storage temporarily unavailable');
        }
        return store.get(k) ?? null;
      },
      set:async (k,v) => {
        if (failNextWrite?.(k,v)) {
          failNextWrite = undefined;
          throw new Error('Interrupted attachment write');
        }
        store.set(k,v);
      },
      remove:async k => { store.delete(k); },
      path:() => network ? context(side) : null,
      allowed:() => battery,
      seek:async (peer,_scope,revalidate) => { sought.push(peer); if (revalidate) revalidations.push(peer); },
      wakeAt:deadline => deadlines.push(deadline),
      send:async (_ctx,message) => {
        if (side === 0 && refuseOnce === message.k) {
          refuseOnce = undefined;
          return false;
        }
        if (network) {
          sent.push({message,file:false});
          mailbox.push({to:other,message,path:context(other)});
        }
        return network;
      },
      stage:async (_ctx,message) => {
        const payload = String(serial++);
        staged.set(payload,{data:message,from:side});
        return {payload,length:JSON.stringify(message).length};
      },
      expect:async (_ctx,payload) => {expected.add(payload); return true;},
      submit:async (_ctx,payload) => {
        if (failFile) return false;
        const stagedFile = staged.get(payload);
        if (!stagedFile || stagedFile.from !== side || !expected.has(payload)) return false;
        nativeSizes.push((stagedFile.data as {bytes:string}).bytes.length);
        sent.push({message:stagedFile.data,file:true});
        mailbox.push({to:other,message:stagedFile.data,path:context(other),file:payload});
        return true;
      },
      cancel:async (_ctx,payload) => {if (staged.get(payload)?.from === side) staged.delete(payload); expected.delete(payload);},
    };
    return new DirectAttachments(io);
  }
  const nodes = [make(0),make(1)];
  async function one(drop?: (m: Packet) => boolean) {
    const packet = mailbox.shift();
    if (!packet) return false;
    if (packet.message.k === 'data') ranges.push(packet.message.offset);
    if (!drop?.(packet)) await nodes[packet.to]!.receive(packet.path,packet.message,packet.file);
    return true;
  }
  async function drain() { while (await one()) {} }
  async function run(limit:number) {
    for (let i=0;i<limit;i++) {
      await nodes[0]!.tick();
      await nodes[1]!.tick();
      await drain();
      clock += 10;
    }
  }
  function restart() {nodes[0]=make(0);nodes[1]=make(1);route++;expected.clear();staged.clear();mailbox.length=0;}
  return {nodes,make,context,one,drain,run,restart,ranges,nativeSizes,mailbox,sought,sent,records,deadlines,revalidations,now:() => clock,
    interruptRead: (at: (key: string) => boolean) => { failNextRead = at; },
    interruptWrite: (at: (key: string, value: string) => boolean) => { failNextWrite = at; },
    failFile: () => { failFile = true; },
    refuseNext: (kind: Control['k']) => { refuseOnce = kind; },
    allowTyped: (enabled: boolean) => {typed = enabled;},
    senderRouteScope: (scope: string | undefined) => {senderRouteScope = scope;},
    pause: () => {battery=false;}, resume:() => {battery=true;},
    offline:() => {network=false;}, online:() => {network=true;}, advance:(ms:number) => {clock+=ms;}};
}

const fixture = (n:number) => Uint8Array.from({length:n},(_,i) => (i*13)%251);

it('exposes only live transport handoffs and never credits unconfirmed bytes', async () => {
  const air = endpoints(false);
  const phone = air.nodes[0]!;
  const ctx = air.context(0);
  await phone.queue(ctx,id,'fixture.bin',fixture(5000));
  const view = async () => (await phone.list(ctx))[0] as Item & { handoff?: string };
  expect((await view()).handoff).toBeUndefined();
  await phone.tick();
  expect(await view()).toMatchObject({handoff:'offer',offset:0,complete:false});
  await air.drain();
  await phone.tick();
  expect(await view()).toMatchObject({handoff:'data',offset:0,complete:false});
  air.offline();
  expect((await view()).handoff).toBeUndefined();
  air.online();
  air.advance(6000);
  expect((await view()).handoff).toBeUndefined();
  await air.drain();
  expect(await view()).toMatchObject({complete:false,offset:4096});
  await phone.tick();
  expect(await view()).toMatchObject({handoff:'data',complete:false,offset:4096});
  await air.drain();
  expect(await view()).toMatchObject({complete:true,offset:5000});
  expect((await view()).handoff).toBeUndefined();
  expect([...air.records[0]!.values()].some(value => value.includes('"handoff":'))).toBe(false);
});

it('counts native file handoff only after submission, with no premature receipt', async () => {
  const air = endpoints(true);
  const phone = air.nodes[0]!;
  const ctx = air.context(0);
  await phone.queue(ctx,id,'large.bin',fixture(48000));
  await phone.tick();
  await air.drain();
  await phone.tick();
  expect((await phone.list(ctx))[0]).not.toHaveProperty('handoff');
  await air.one();
  await air.one();
  expect((await phone.list(ctx))[0]).toMatchObject({handoff:'data',offset:0,complete:false});
  await air.drain();
  expect((await phone.list(ctx))[0]).toMatchObject({offset:48000,complete:true});
});

it('does not advertise progress on a refused offer', async () => {
  const air = endpoints();
  const phone = air.nodes[0]!;
  await phone.queue(air.context(0),id,'file.bin',fixture(5000));
  air.refuseNext('offer');
  await phone.tick();
  expect((await phone.list(air.context(0)))[0]).not.toHaveProperty('handoff');
});


it('admits a thirteenth sequential attachment after verified completions', async () => {
  const air = endpoints();
  const bytes = fixture(5000);
  for (let i = 1; i <= 13; i++) {
    const transfer = `9eff3d36-4871-4e73-885f-${i.toString(16).padStart(12,'0')}`;
    const name = `fixture-${i}.bin`;
    await air.nodes[0]!.queue(air.context(0),transfer,name,bytes);
    await air.run(4);
    expect(await air.nodes[1]!.completed(air.context(1),transfer,false)).toEqual({name,data:bytes});
    const sent = (await air.nodes[0]!.list(air.context(0))).find(item => item.id === transfer);
    expect(sent?.complete).toBe(true);
  }
  const earliest = '9eff3d36-4871-4e73-885f-000000000001';
  const reoffer = air.sent.find(({message}) => message.k === 'offer' && message.id === earliest)!.message;
  air.restart();
  await air.nodes[1]!.receive(air.context(1),reoffer);
  expect(air.mailbox[0]?.message).toMatchObject({k:'progress',id:earliest,offset:bytes.length,complete:true});
  expect((await air.nodes[1]!.list(air.context(1)))).toHaveLength(13);
  expect(await air.nodes[1]!.completed(air.context(1),earliest,false)).toEqual({name:'fixture-1.bin',data:bytes});
});

it('limits pending work independently of verified history', async () => {
  const air = endpoints();
  for (let i = 1; i <= 4; i++) {
    const transfer = `9eff3d36-4871-4e73-885f-${i.toString(16).padStart(12,'0')}`;
    await air.nodes[0]!.queue(air.context(0),transfer,'fixture.bin',fixture(100));
  }
  await expect(air.nodes[0]!.queue(air.context(0),id,'pending.bin',fixture(100))).rejects.toThrow('Nearby attachment queue full');
});

it('reserves a bounded combined budget for incoming and outgoing attachment bytes', async () => {
  const air = endpoints();
  const bytes = fixture(100);
  const manifest = await air.nodes[0]!.queue(air.context(0),id,'fixture.bin',bytes);
  await air.run(4);
  const index = 'smartpath-direct-attachments-v1';
  for (let side = 0; side < 2; side++) {
    const store = air.records[side]!;
    const [retained] = JSON.parse(store.get(index)!) as Item[];
    // Fill the remaining byte budget through journal metadata without allocating sixty MiB in this test.
    const history = Array.from({length:12},(_,i) => ({...retained,
      id:`9eff3d36-4871-4e73-885f-${i.toString(16).padStart(12,'0')}`,
      size:i === 11 ? DIRECT_ATTACHMENT_MAX - 512 * 1024 : DIRECT_ATTACHMENT_MAX,
    }));
    store.set(index,JSON.stringify([retained,...history]));
  }
  air.restart();
  await expect(air.nodes[0]!.queue(air.context(0),id2,'another.bin',bytes)).rejects.toThrow('Nearby attachment storage full');
  const offer = {k:'offer',id:id2,hash:manifest.hash,name:manifest.name,size:manifest.size,created:manifest.created};
  await air.nodes[1]!.receive(air.context(1),offer);
  expect(air.mailbox).toHaveLength(0);
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toEqual({name:manifest.name,data:bytes});
});

it('recovers fully written staged files and frees incomplete queue slots after restart', async () => {
  const sim = endpoints();
  const bytes = Uint8Array.from({length:5_000}, (_,i) => i % 251);
  sim.interruptWrite(key => key.includes('/'));
  await expect(sim.nodes[0]!.queue(sim.context(0),id,'partial.bin',bytes)).rejects.toThrow('Interrupted attachment write');
  sim.restart();
  await expect(sim.nodes[0]!.list(sim.context(0))).resolves.toEqual([]);

  sim.interruptWrite((key,value) => !key.includes('/') && !value.includes(String(Number.MAX_SAFE_INTEGER)));
  await expect(sim.nodes[0]!.queue(sim.context(0),id2,'durable.bin',bytes)).rejects.toThrow('Interrupted attachment write');
  sim.restart();
  await sim.run(20);
  const stored = await sim.nodes[1]!.completed(sim.context(1),id2,false);
  expect(stored?.data).toEqual(bytes);
  expect((await sim.nodes[0]!.list(sim.context(0))).map(x => [x.id,x.complete])).toEqual([[id2,true]]);
});

it('persists a FILE range, drops its ACK, rotates connections and resumes from durable receiver offset', async () => {
  const air=endpoints();
  const bytes=fixture(384 * 1024 + 237);
  await air.nodes[0]!.queue(air.context(0),id,'fixture.bin',bytes);
  await air.nodes[0]!.tick(); await air.drain(); // offer and progress
  await air.nodes[0]!.tick(); // FILE descriptor, READY, FILE bytes
  expect(await air.one()).toBe(true);
  expect(await air.one()).toBe(true);
  expect(await air.one()).toBe(true);
  expect(air.mailbox[0]?.message).toMatchObject({k:'progress',offset:131072,complete:false});
  air.restart(); // ACK is deliberately lost while both applications restart
  expect(await air.nodes[0]!.reconnectCandidates()).toEqual([{peer:receiverId,scope:air.context(0).scope}]);
  expect(await air.nodes[1]!.reconnectCandidates()).toEqual([{peer:senderId,scope:air.context(1).scope}]);
  air.advance(7_000);
  await air.run(10);
  expect(air.ranges.filter(x => x === 0)).toHaveLength(1);
  expect(air.ranges).toContain(131072);
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toEqual({name:'fixture.bin',data:bytes});
  expect((await air.nodes[0]!.list(air.context(0)))[0]?.complete).toBe(true);
});

test.each(['missing', 'changed', 'legacy'] as const)('resumes after a %s range in the durable prefix', async mode => {
  const air = endpoints();
  const rangeSize = 128 * 1024;
  const bytes = fixture(4 * rangeSize);
  await air.nodes[0]!.queue(air.context(0),id,'fixture.bin',bytes);
  await air.run(4); // offer followed by three committed FILE ranges
  const store = air.records[1]!;
  const key = [...store.keys()].find(k => k.endsWith(`/${rangeSize}`))!;
  expect(key).toBeDefined();
  if (mode === 'missing') store.delete(key);
  if (mode === 'changed') store.set(key,'AAAA' + store.get(key)!.slice(4));
  if (mode === 'legacy') {
    const index = 'smartpath-direct-attachments-v1';
    const journal = JSON.parse(store.get(index)!) as { ranges: { hash?: string }[] }[];
    for (const range of journal[0]!.ranges) delete range.hash;
    store.set(index,JSON.stringify(journal));
  }
  air.restart();
  await air.run(12);
  expect(air.ranges.slice(3)).toEqual(mode === 'legacy'
    ? [0,rangeSize,2 * rangeSize,3 * rangeSize]
    : [rangeSize,2 * rangeSize,3 * rangeSize]);
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toEqual({name:'fixture.bin',data:bytes});
  expect((await air.nodes[0]!.list(air.context(0)))[0]?.complete).toBe(true);
});

it('revalidates the stored prefix after a final digest failure on the same connection', async () => {
  const air = endpoints(false);
  const bytes = fixture(3 * 4096);
  await air.nodes[0]!.queue(air.context(0),id,'fixture.bin',bytes);
  await air.run(3); // offer and two committed BYTES ranges
  const store = air.records[1]!;
  const key = [...store.keys()].find(k => k.endsWith('/4096'))!;
  store.set(key,'AAAA' + store.get(key)!.slice(4));
  await air.run(1); // the whole-file digest rejects completion
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toBeNull();
  air.advance(6_000);
  await air.run(1); // expire the unacknowledged range
  air.advance(500);
  await air.run(4);
  expect(air.ranges).toEqual([0,4096,8192,4096,8192]);
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toEqual({name:'fixture.bin',data:bytes});
});

it('withholds progress without rewinding when encrypted storage cannot be read', async () => {
  const air = endpoints(false);
  const bytes = fixture(3 * 4096);
  await air.nodes[0]!.queue(air.context(0),id,'fixture.bin',bytes);
  await air.run(3);
  air.restart();
  air.interruptRead(key => key.endsWith('/4096'));
  await air.nodes[0]!.tick();
  await expect(air.one()).rejects.toThrow('Encrypted storage temporarily unavailable');
  expect(air.mailbox).toHaveLength(0);
  expect((await air.nodes[1]!.list(air.context(1)))[0]?.offset).toBe(8192);
  air.restart();
  await air.run(3);
  expect(air.ranges).toEqual([0,4096,8192]);
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toEqual({name:'fixture.bin',data:bytes});
});

if (process.env.MEASURE_ATTACHMENT_RESUME === '1') {
  test.each([false,true])('measures resumed native payload and control bytes with damaged storage %s', async damaged => {
    const air = endpoints();
    const bytes = fixture(5 * 1024 * 1024);
    await air.nodes[0]!.queue(air.context(0),id,'measurement.bin',bytes);
    await air.run(11); // 10 of 40 FILE ranges durable
    if (damaged) {
      const store = air.records[1]!;
      const key = [...store.keys()].find(k => k.endsWith(`/${128 * 1024 * 9}`))!;
      store.set(key,'AAAA' + store.get(key)!.slice(4));
    }
    air.restart();
    air.sent.length = 0;
    const start = performance.now();
    await air.run(45);
    for (let i = 0; i < 3; i++) {
      if ((await air.nodes[0]!.list(air.context(0)))[0]?.complete) break;
      air.advance(6_000);
      await air.run(1);
      air.advance(4_000);
      await air.run(4);
    }
    const completed = await air.nodes[1]!.completed(air.context(1),id,false);
    const verified = !!completed && Buffer.compare(Buffer.from(completed.data),Buffer.from(bytes)) === 0;
    const expected = !damaged || process.env.ATTACHMENT_RESUME_BASELINE !== '1';
    expect(verified).toBe(expected);
    expect((await air.nodes[0]!.list(air.context(0)))[0]?.complete).toBe(expected);
    const byteLength = (file: boolean) => air.sent.filter(record => record.file === file)
      .reduce((sum,record) => sum + Buffer.byteLength(JSON.stringify(record.message)),0);
    process.stdout.write('ATTACHMENT_RESUME_BYTES ' + JSON.stringify({damaged, verified,
      fileRanges:air.sent.filter(record => record.file).length,
      fileJsonBytes:byteLength(true), controlJsonBytes:byteLength(false), hostMs:performance.now() - start}) + '\n');
  },120_000);
}

it('uses BYTES for small ranges and interleaves opposite directions without claiming a handoff as delivery', async () => {
  const air=endpoints();
  const first=fixture(4_800), second=fixture(5_000);
  await air.nodes[0]!.queue(air.context(0),id,'first.bin',first);
  await air.nodes[1]!.queue(air.context(1),id2,'second.bin',second);
  await air.nodes[0]!.tick();
  expect(await air.nodes[0]!.completed(air.context(0),id,true)).toBeNull();
  air.pause();
  await air.drain();
  expect(await air.nodes[1]!.list(air.context(1))).toHaveLength(1);
  air.advance(8_000);
  air.resume();
  await air.run(4);
  air.advance(1_000);
  await air.run(22);
  expect(air.nativeSizes).toEqual([]);
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toEqual({name:'first.bin',data:first});
  expect(await air.nodes[0]!.completed(air.context(0),id2,false)).toEqual({name:'second.bin',data:second});
});

it.each([true,false])('delivers an original 62 KB photo with negotiated FILE capability %s', async (files) => {
  const air = endpoints(files);
  const bytes = fixture(62_000);
  // A bounded JPEG header and terminator exercise the typed image path without transcoding the data.
  bytes.set([255,216,255,192,0,8,8,0,36,0,48,1,255,218]);
  bytes.set([255,217],bytes.length - 2);
  const media = {kind:'image'} as const;
  await air.nodes[0]!.queue(air.context(0),id,'photo.jpg',bytes,media);
  await air.run(20);
  const submitted = air.sent.filter(entry => entry.message.k === 'data');
  expect(submitted).toHaveLength(files ? 1 : 16);
  expect(submitted.filter(entry => entry.file)).toHaveLength(files ? 1 : 0);
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toEqual({name:'photo.jpg',data:bytes,media});
  expect((await air.nodes[0]!.list(air.context(0)))[0]?.complete).toBe(true);
});

it('ignores obsolete routes and only acknowledges complete bytes after digest verification', async () => {
  const air=endpoints(false);
  const bytes=fixture(1_000);
  await air.nodes[0]!.queue(air.context(0),id,'small.bin',bytes);
  await air.nodes[0]!.tick(); await air.drain();
  await air.nodes[0]!.tick();
  const packet=air.mailbox.shift()!;
  expect(packet.message.k).toBe('data');
  if (packet.message.k!=='data') throw new Error('Missing data');
  await air.nodes[1]!.receive({...packet.path,path:{token:'old',binding:'old'}},packet.message);
  await air.nodes[1]!.receive(packet.path,{...packet.message,bytes:'AAAA' + packet.message.bytes.slice(4)});
  expect(air.mailbox).toHaveLength(0);
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toBeNull();
  await air.nodes[1]!.receive(packet.path,packet.message);
  await air.drain();
  expect((await air.nodes[0]!.list(air.context(0)))[0]?.complete).toBe(true);
});

it.each([62_000, 100_000])('bounds reconnection probes and retries a rejected %i-byte FILE over BYTES', async (size) => {
  const air=endpoints();
  const bytes=fixture(size);
  await air.nodes[0]!.queue(air.context(0),id,'large.bin',bytes);
  air.offline();
  await air.run(20);
  expect(air.sought).toEqual([receiverId]);
  air.online();
  air.failFile();
  await air.run(35);
  expect(air.nativeSizes).toHaveLength(0);
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toEqual({name:'large.bin',data:bytes});
});

if (process.env.RUN_NATIVE_ATTACHMENT_HOST_GRID === '1') {
  test.each([5000,62000,100000,1048576,5242880])('host storage and scheduler grid at %i bytes', async size => {
    for (let iteration=0;iteration<20;iteration++) {
      const bytes=fixture(size), air=endpoints();
      const started=performance.now();
      const cpuStart=process.cpuUsage();
      await air.nodes[0]!.queue(air.context(0),id,'fixture.bin',bytes);
      let turns = 0;
      let sent = (await air.nodes[0]!.list(air.context(0)))[0];
      while (!sent?.complete && turns < 44) {
        await air.run(1);
        turns++;
        sent = (await air.nodes[0]!.list(air.context(0)))[0];
      }
      const receiver=await air.nodes[1]!.completed(air.context(1),id,false);
      expect(receiver && Buffer.compare(Buffer.from(receiver.data),Buffer.from(bytes))).toBe(0);
      expect(sent?.complete).toBe(true);
      const cpu = process.cpuUsage(cpuStart);
      const dataRanges = air.sent.filter(entry => entry.message.k === 'data').length;
      const appJsonBytes = air.sent.reduce((total,entry) => total + Buffer.byteLength(JSON.stringify(entry.message)),0);
      process.stdout.write('NATIVE_ATTACHMENT_HOST ' + JSON.stringify({size,iteration,ms:performance.now()-started,
        cpuMs:(cpu.user+cpu.system)/1_000,rssBytes:process.memoryUsage().rss,turns,dataRanges,
        fileRanges:air.nativeSizes.length,appJsonBytes,delivered:true}) + '\n');
    }
  },120_000);
}

it('preserves typed voice metadata and encoded bytes through the direct lane', async () => {
  const air = endpoints();
  const bytes = fixture(5101);
  const media = {kind:'voice',durationMs:3400} as const;
  await air.nodes[0]!.queue(air.context(0),id,'voice.opus',bytes,media);
  await air.run(7);
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toEqual({name:'voice.opus',data:bytes,media});
});

it('rejects a non-JPEG or oversized image before preview or transfer', async () => {
  const air = endpoints();
  await expect(air.nodes[0]!.queue(air.context(0),id,'photo.jpg',fixture(12),{kind:'image'}))
    .rejects.toThrow('Invalid or unavailable');
  await expect(air.nodes[0]!.queue(air.context(0),id,'photo.jpg',fixture(262145),{kind:'image'}))
    .rejects.toThrow('Invalid or unavailable');
  expect(await air.nodes[0]!.list(air.context(0))).toEqual([]);
});

it('keeps prepared voice bytes local until a fresh bound route is available', async () => {
  const air = endpoints();
  const actionContext = air.context(0);
  const data = fixture(4_800);
  const media = {kind:'voice', durationMs:3200} as const;
  air.offline();
  await air.nodes[0]!.queue(actionContext,id,'Voice note.opus',data,media);
  await air.run(4);
  expect(air.sent).toHaveLength(0);
  expect((await air.nodes[0]!.list(actionContext))[0]?.complete).toBe(false);

  air.restart();
  air.online();
  air.advance(6_001);
  await air.run(10);
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toEqual({name:'Voice note.opus',data,media});
  expect((await air.nodes[0]!.list(air.context(0)))[0]?.complete).toBe(true);
});


it('leaves reserved journal space for small media without evicting completed attachments', async () => {
  const air = endpoints();
  const initial = await air.nodes[0]!.queue(air.context(0),id,'fixture.bin',fixture(100));
  await air.run(4);
  const index = 'smartpath-direct-attachments-v1';
  for (const records of air.records) {
    const [entry] = JSON.parse(records.get(index)!) as Item[];
    const oldBulk = Array.from({length:12},(_,i) => ({...entry,
      id:`9eff3d36-4871-4e73-885f-${(201+i).toString(16).padStart(12,'0')}`,
      size:i === 11 ? DIRECT_ATTACHMENT_MAX - 700 * 1024 : DIRECT_ATTACHMENT_MAX,
    }));
    records.set(index,JSON.stringify([entry,...oldBulk]));
  }
  air.restart();
  await expect(air.nodes[0]!.queue(air.context(0),id2,'extra.bin',fixture(100))).rejects.toThrow('Nearby attachment storage full');
  const data = fixture(4_800);
  const media = {kind:'voice', durationMs:3200} as const;
  await air.nodes[0]!.queue(air.context(0),id2,'Voice note.opus',data,media);
  await air.run(10);
  expect(await air.nodes[1]!.completed(air.context(1),id2,false)).toEqual({name:'Voice note.opus',data,media});
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toEqual({name:initial.name,data:fixture(100)});
  expect(await air.nodes[1]!.list(air.context(1))).toHaveLength(14);
});


it('wakes on an unanswered offer and its exact backoff without a periodic outbox tick', async () => {
  const air = endpoints();
  const data = fixture(4_800);
  const start = air.now();
  await air.nodes[0]!.queue(air.context(0),id,'fixture.bin',data);
  await air.nodes[0]!.tick();
  await air.one(packet => packet.message.k === 'offer');
  expect(air.deadlines.at(-1)).toBe(start + 6_000);

  air.advance(6_000);
  await air.nodes[0]!.tick();
  expect(air.deadlines.at(-1)).toBe(start + 6_500);
  expect(air.revalidations).toEqual([air.context(0).peer]);
  air.advance(500);
  await air.nodes[0]!.tick();
  await air.drain();
  await air.run(5);
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toEqual({name:'fixture.bin',data});
  expect((await air.nodes[0]!.list(air.context(0)))[0]?.complete).toBe(true);
  expect(air.sent.filter(packet => packet.message.k === 'offer')).toHaveLength(2);
});


it('keeps its durable retry wake when a recovered route arrives before the backoff expires', async () => {
  const air = endpoints();
  const data = fixture(5_000);
  const start = air.now();
  await air.nodes[0]!.queue(air.context(0),id,'fixture.bin',data);
  await air.nodes[0]!.tick();
  await air.one(packet => packet.message.k === 'offer');
  air.advance(25);
  air.offline();
  await air.nodes[0]!.tick();
  expect(air.deadlines.at(-1)).toBe(start+525);
  air.online();
  air.advance(300);
  await air.nodes[0]!.tick();
  expect(air.deadlines.at(-1)).toBe(start+525);
  expect(air.sent.filter(packet => packet.message.k === 'offer')).toHaveLength(1);
  air.advance(200);
  await air.nodes[0]!.tick();
  await air.drain();
  await air.run(5);
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toEqual({name:'fixture.bin',data});
  expect((await air.nodes[0]!.list(air.context(0)))[0]?.complete).toBe(true);
});


it('durably queues a photo before any route, then waits for the original identity and typed capability after restart', async () => {
  const air = endpoints();
  const {peer,scope} = air.context(0);
  const owner = {peer,scope};
  const data = fixture(5_000);
  data.set([255,216,255,192,0,8,8,0,36,0,48,1,255,218]);
  data.set([255,217],data.length-2);
  const media = {kind:'image'} as const;

  air.offline();
  await air.nodes[0]!.queue(owner,id,'Photo.jpg',data,media);
  await air.nodes[0]!.tick();
  expect(air.sent).toHaveLength(0);
  expect(await air.nodes[0]!.list(owner)).toEqual([expect.objectContaining({id,offset:0,complete:false})]);
  expect(await air.nodes[1]!.list(air.context(1))).toEqual([]);

  air.restart();
  air.online();
  air.senderRouteScope('different-account-at-saved-peer-label');
  await air.nodes[0]!.tick();
  expect(air.sent).toHaveLength(0);
  expect(await air.nodes[0]!.list(air.context(0))).toEqual([]);

  air.senderRouteScope(undefined);
  air.allowTyped(false);
  await air.nodes[0]!.tick();
  expect(air.sent).toHaveLength(0);
  expect((await air.nodes[0]!.list(owner))[0]?.complete).toBe(false);

  air.allowTyped(true);
  await air.run(10);
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toEqual({name:'Photo.jpg',data,media});
  expect((await air.nodes[0]!.list(owner))[0]?.complete).toBe(true);
});

it('still refuses staging without active local authorization even while disconnected', async () => {
  const air = endpoints();
  const {peer,scope} = air.context(0);
  air.offline();
  air.pause();
  await expect(air.nodes[0]!.queue({peer,scope},id,'fixture.bin',fixture(100))).rejects.toThrow('Invalid or unavailable');
  expect(await air.nodes[0]!.list({peer,scope})).toEqual([]);
});

it.each(['offer','data','file'] as const)('rearms the durable sender when the native layer refuses a %s before handoff', async kind => {
  const air = endpoints(kind === 'file');
  const bytes = fixture(kind === 'file' ? 70_000 : 512);
  await air.nodes[0]!.queue(air.context(0),id,'test.bin',bytes);
  if (kind !== 'offer') {
    await air.nodes[0]!.tick();
    await air.drain();
  }
  air.deadlines.length = 0;
  air.refuseNext(kind);
  await air.nodes[0]!.tick();
  expect(air.deadlines).toEqual([epoch+500]);
  expect((await air.nodes[0]!.list(air.context(0)))[0]?.complete).toBe(false);
  air.advance(499);
  await air.nodes[0]!.tick();
  expect(air.mailbox).toHaveLength(0);
  air.advance(1);
  await air.run(15);
  expect(await air.nodes[1]!.completed(air.context(1),id,false)).toEqual({name:'test.bin',data:bytes});
  expect((await air.nodes[0]!.list(air.context(0)))[0]?.complete).toBe(true);
});

// A small, synthetic JPEG of color bars. Both ends use the production transfer engine with in-memory IO.
const colorBars = Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYzLjI0LjEwMAD/2wBDAAgGBgcGBwgICAgICAkJCQoKCgkJCQkKCgoKCgoMDAwKCgoKCgoKDAwMDA0ODQ0NDA0ODg8PDxISEREVFRUZGR//xACUAAEBAQEBAQEAAAAAAAAAAAAABQYIBwQCAQACAwEBAQEAAAAAAAAAAAAGBAcFAAMIAgEQAQAAAQ0BAAAAAAAAAAAAAAAEAQcFAzQINsSytYVGhIIRAAEABQgFBwkJAQEAAAAAAAAREgEEAhMGwYFCRITDA2EFFDEVM1Eic0GysRbjNCFkYqJy4uGzgqRSY0MkozL/wAARCABgAKADASIAAhEAAxEA/9oADAMBAAIRAxEAPwDfgMYJSqlA+fVwxGSMO1qqkAA87mbAT+QgElWSQhPm4YjJGHW1VSAAeMGeAT+enwkqySEJ83DEZIw62qqQADxgzgCfyEDqkBEBYBKVUoHz6uGIyRh2tVUgAHnczYCfyEAkqySEJ83DEZIw62qqQADxgzwCfz0+ElWSQhPm4YjJGHW1VSAAeMGcAT+QgdUgIgLAJSqlA+fVwxGSMO1qqkAA87mbAT+QgElWSQhPm4YjJGHW1VSAAeMGeAT+enwkqySEJ83DEZIw62qqQADxgzgCfyEDqkBEBYBKVUoHz6uGIyRh2tVUgAHnczYCfyEAkqySEJ83DEZIw62qqQADxgzwCfz0+ElWSQhPm4YjJGHW1VSAAeMGcAT+QgBaA/5z+6/9vRiu+fB833EVMa1tJp8b0R7NviVLOB85Xg0USkju8OlahZdZZkLeiBCFNfE7Oz912QSf/uKFiVuCWo/brPHh34BotDk8dYPELw3XOTyQmddv7zpoNFu6qyfbKpQiFreEmzoCrRzslI2Q7mhPfL6uyPPnma8PrabryjJdeTk1+5ZKyuuFCECe2HvlWR6kjJL2l0rq6oUIV1kEXkaOtNZ86ZFM+7N3PRsjlV0xshQorxY1qUrN6Co0zvJQsasn2o4Ipae/DnkfvKf8Xz/ZAjzF9/8A03pzoZz4/AXeXneFeqqqnvTxRqZ0FxsLYXIu8f6JeWk/65NWTX+ONKVtXA/Y/D6S5cHWw5AGMbABfg2G0mnxvRHs2+JYttJp8b0R7NviXPT8zpPoi8LTq78/ou0g8TDpsBSF+HiF4brnJ5J7e8QvDdc5PJHNl+u6L8/4cR1dudhr8jTxAASFgEaOtNZ86ZFlGjrTWfOmRW7b9Wg7VnhjF3zm2fUzyNPnAUIkAGMH0vmfSxj5gGMf/9k=','base64'));

test.each([0,1])('photo and 5 MiB file recover byte-for-byte, sender side %i', async side => {
  const air=endpoints(), peer=1-side;
  const bytes=fixture(DIRECT_ATTACHMENT_MAX);
  const digest=(a:Uint8Array)=>require('crypto').createHash('sha256').update(a).digest('hex');
  await air.nodes[side]!.queue(air.context(side),id,'grid.jpg',colorBars,{kind:'image'});
  await air.run(4);
  const photo=await air.nodes[peer]!.completed(air.context(peer),id,false);
  expect(photo?.data.length).toBe(colorBars.length);
  expect(digest(photo!.data)).toBe(digest(colorBars));
  await air.nodes[side]!.queue(air.context(side),id2,'limit.bin',bytes);
  await air.run(5);
  const status=async()=> (await air.nodes[side]!.list(air.context(side))).find(x=>x.id===id2);
  const progress=await status();
  expect(progress?.complete).toBe(false);
  expect(progress!.offset).toBeGreaterThan(0);
  expect(progress!.offset).toBeLessThan(bytes.length);
  air.offline(); air.restart(); air.advance(7000); await air.run(2);
  expect((await status())?.complete).toBe(false);
  air.online(); air.advance(7000); await air.run(50);
  const copy=await air.nodes[peer]!.completed(air.context(peer),id2,false);
  expect((await status())?.complete).toBe(true);
  expect(copy?.data.length).toBe(bytes.length);
  expect(digest(copy!.data)).toBe(digest(bytes));
  expect(Buffer.compare(Buffer.from(copy!.data),Buffer.from(bytes))).toBe(0);
  process.stdout.write('QA_HOST_VERIFIED '+JSON.stringify({side,photo:photo!.data.length,jpeg:digest(photo!.data),
    offset:progress!.offset,file:bytes.length,hash:digest(copy!.data)})+'\n');
},30000);

it('does not transfer even one byte above the direct file cap',async()=>{
  const air=endpoints();
  expect(DIRECT_ATTACHMENT_MAX).toBe(5242880);
  await expect(air.nodes[0]!.queue(air.context(0),id,'over.bin',new Uint8Array(DIRECT_ATTACHMENT_MAX+1))).rejects.toThrow();
  expect(air.sent).toHaveLength(0);
  expect(await air.nodes[0]!.list(air.context(0))).toHaveLength(0);
});

it('local removal cancels a queued file without notifying the peer or resuming on restart',async()=>{
  const a=endpoints(false), ctx=a.context(0);
  const file=await a.nodes[0]!.queue(ctx,id,'fixture.bin',fixture(7000));
  expect(await a.nodes[0]!.removeLocal(ctx,id,true,file.hash)).toBe(true);
  a.restart(); await a.run(5);
  expect(a.sent).toEqual([]);
  expect(await a.nodes[0]!.list(ctx)).toEqual([]);
  expect(await a.nodes[0]!.completed(ctx,id,true)).toBeNull();
  expect(a.records[0]!.size).toBe(1);
});
it('recall targets only an incoming file with the right owner and digest and suppresses late offers',async()=>{
  const a=endpoints(false);
  const {attachmentRecallId}=require('../src/features/nearby/directAttachments');
  const file=await a.nodes[0]!.queue(a.context(0),id,'fixture.bin',fixture(7000));
  await a.run(8);
  const receiver=a.nodes[1]!, ctx=a.context(1), ref=attachmentRecallId(file);
  expect(ref).toMatch(/^att:[a-f0-9]{60}$/);
  expect(await receiver.recallIncoming({...ctx,scope:'stale'},ref)).toBe(false);
  expect(await receiver.recallIncoming(ctx,attachmentRecallId({...file,hash:'1'.repeat(64)}))).toBe(false);
  expect(await a.nodes[0]!.recallIncoming(a.context(0),ref)).toBe(false);
  expect((await receiver.completed(ctx,id,false))?.data.length).toBe(7000);
  expect(await receiver.recallIncoming(ctx,ref)).toBe(true);
  a.restart();
  await a.nodes[1]!.receive(a.context(1),{...file,k:'offer'});
  expect(await a.nodes[1]!.list(a.context(1))).toEqual([]);
  expect(await a.nodes[1]!.completed(a.context(1),id,false)).toBeNull();
  expect(a.records[1]!.size).toBe(1);
  expect((await a.nodes[0]!.completed(a.context(0),id,true))?.data.length).toBe(7000);
});
it('a failed removal write leaves the original verified bytes intact',async()=>{
  const a=endpoints(false),ctx=a.context(1);
  const file=await a.nodes[0]!.queue(a.context(0),id,'fixture.bin',fixture(7000));
  await a.run(8);
  a.interruptWrite(()=>true);
  await expect(a.nodes[1]!.removeLocal(ctx,id,false,file.hash)).rejects.toThrow();
  expect((await a.nodes[1]!.completed(ctx,id,false))?.data.length).toBe(7000);
});
