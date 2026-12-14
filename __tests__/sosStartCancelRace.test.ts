jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3, High: 4, Low: 2 },
  getForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
}));
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
jest.mock('@/utils/haptics', () => ({ sosAlertAsync: jest.fn(async () => undefined) }));

import { P2PMeshController } from '@/engines/P2PMeshBridge';
import { zeroTrustSecurity } from '@/engines/ZeroTrustSecurity';
import { useAppStore } from '@/store/useAppStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';

function fixture() {
  const controller = new P2PMeshController();
  let nextId = 0;
  const boundary = {
    profile: useAppStore.getState().profile,
    group: { groupId:'emergency-fixture',groupKeyBase64:'Zml4dHVyZQ==',referencePressureHpa:1013 },
    applyDutyCycle: jest.fn(),
    refreshBeaconAdvertisement: jest.fn<Promise<void>,[]>(async () => {}),
    quickLocation: jest.fn<Promise<null>,[]>(async () => null),
    newMsgId: () => 'sos-fixture-'+(++nextId),
    sendReliable: jest.fn(async (_channel:string,_body:{id:string}) => 1),
    transmit: jest.fn(async (_channel:string,_body:{id:string}) => 1),
  };
  Object.assign(controller,boundary);
  return { controller, ...boundary };
}

function held<T>() {
  let entered!: () => void;
  let finish!: (value:T) => void;
  const ready = new Promise<void>(resolve => { entered = resolve; });
  const release = new Promise<T>(resolve => { finish = resolve; });
  return { ready,finish,hold:() => { entered(); return release; } };
}

describe('SOS starts and cancellations', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    useMeshLinkStore.getState().setMySos(null);
  });
  afterEach(() => {
    useMeshLinkStore.getState().setMySos(null);
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('discards a start that finishes updating the beacon after cancellation', async () => {
    const f = fixture();
    const beacon = held<void>();
    f.refreshBeaconAdvertisement.mockImplementationOnce(beacon.hold);
    const start = f.controller.setSos(true);
    await beacon.ready;
    await f.controller.setSos(false);
    beacon.finish(undefined);
    await start;

    expect(f.sendReliable).not.toHaveBeenCalled();
    expect(useMeshLinkStore.getState().mySos).toBeNull();
  });

  it('does not enqueue a cancelled alert when its location finally returns', async () => {
    const f = fixture();
    const location = held<null>();
    f.quickLocation.mockImplementationOnce(location.hold);
    const start = f.controller.setSos(true);
    await location.ready;
    const oldId = useMeshLinkStore.getState().mySos?.id;
    expect(oldId).toBeDefined();
    await f.controller.setSos(false);
    location.finish(null);
    await start;

    expect(f.sendReliable).not.toHaveBeenCalled();
    expect(f.transmit).toHaveBeenCalledWith('sos_cancel',expect.objectContaining({id:oldId}));
    expect(useMeshLinkStore.getState().mySos).toBeNull();
  });

  it('a new alert has a new identity even when the previous cancel beacon is slow', async () => {
    const f = fixture();
    await f.controller.setSos(true);
    const oldId = useMeshLinkStore.getState().mySos?.id;
    const beacon = held<void>();
    f.refreshBeaconAdvertisement.mockImplementationOnce(beacon.hold);
    const cancel = f.controller.setSos(false);
    await beacon.ready;
    await f.controller.setSos(true);
    const replacement = useMeshLinkStore.getState().mySos?.id;
    beacon.finish(undefined);
    await cancel;

    expect(replacement).toBeDefined();
    expect(replacement).not.toBe(oldId);
    expect(useMeshLinkStore.getState().mySos?.id).toBe(replacement);
    expect(f.transmit).toHaveBeenCalledWith('sos_cancel',expect.objectContaining({id:oldId}));
  });

  it('does not send old cancellation retries into a replacement group', async () => {
    const f = fixture();
    await f.controller.setSos(true);
    await f.controller.setSos(false);
    Object.assign(f.controller,{group:{...f.group,groupId:'new-group'}});
    jest.advanceTimersByTime(15_000);

    expect(f.transmit).toHaveBeenCalledTimes(1);
  });

  it('does not enter the router if the alert was cancelled while sealing', async () => {
    const f = fixture();
    const route = jest.fn(async () => ({routes:[],meshLinks:0}));
    Object.assign(f.controller,{liveRouter:{route},rememberForCatchup:jest.fn()});
    const seal = held<Awaited<ReturnType<typeof zeroTrustSecurity.sealPayload>>>();
    const stub = jest.spyOn(zeroTrustSecurity,'sealPayload').mockImplementationOnce(seal.hold);
    try {
      const body = { id:'sos-sealing-fixture' };
      useMeshLinkStore.getState().setMySos({id:body.id,startedMs:Date.now(),seq:0});
      const prototype = P2PMeshController.prototype as unknown as {
        transmit(channel:'sos',value:{id:string}):Promise<number>;
      };
      const inFlight = prototype.transmit.call(f.controller,'sos',body);
      await seal.ready;
      useMeshLinkStore.getState().setMySos(null);
      seal.finish({nonceHex:'ab'.repeat(24)} as Awaited<ReturnType<typeof zeroTrustSecurity.sealPayload>>);
      await expect(inFlight).resolves.toBe(0);
      expect(route).not.toHaveBeenCalled();
    } finally {
      stub.mockRestore();
    }
  });
});

describe('SOS coordinates at the actual location boundary', () => {
  const location = jest.requireMock('expo-location');

  beforeEach(() => {
    jest.useFakeTimers();
    useMeshLinkStore.getState().setMySos(null);
    location.getForegroundPermissionsAsync.mockResolvedValue({ granted:true });
    location.getCurrentPositionAsync.mockResolvedValue(null);
    location.getLastKnownPositionAsync.mockResolvedValue(null);
  });

  afterEach(() => {
    useMeshLinkStore.getState().setMySos(null);
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it.each(['stale','missing timestamp','future timestamp','outside coordinate range','denied'])(
    'still queues the alert while omitting a %s fix', async (mode) => {
      const f = fixture();
      Reflect.deleteProperty(f.controller,'quickLocation');
      const now = Date.now();
      const position = { coords: { latitude:mode==='outside coordinate range' ? 999 : 22, longitude:40, accuracy:20 },
        timestamp:mode==='stale' ? now-6*60_000 : mode==='missing timestamp' ? undefined : mode==='future timestamp' ? now+60_000 : now };
      location.getCurrentPositionAsync.mockResolvedValue(position);
      location.getLastKnownPositionAsync.mockResolvedValue(position);
      if (mode==='denied') location.getForegroundPermissionsAsync.mockResolvedValue({granted:false});
      await f.controller.setSos(true);
      expect(f.sendReliable).toHaveBeenCalledTimes(1);
      expect(f.sendReliable).toHaveBeenCalledWith('sos',expect.objectContaining({lat:undefined,lng:undefined,accuracyM:undefined}));
    },
  );

  it('retains a plausible recent fix', async () => {
    const f = fixture();
    Reflect.deleteProperty(f.controller,'quickLocation');
    location.getCurrentPositionAsync.mockResolvedValue({coords:{latitude:22,longitude:40,accuracy:20},timestamp:Date.now()});
    await f.controller.setSos(true);
    expect(f.sendReliable).toHaveBeenCalledWith('sos',expect.objectContaining({lat:22,lng:40,accuracyM:20}));
  });
});
