import { base64ToBytes, bytesToBase64 } from '@/engines/BeaconProtocol';
import { parseScreenshotPng } from '@/features/technicalReports/screenshotPng';
import { readReport, received, reportConnectivity, reportWire, submissionDigest } from '@/features/technicalReports/contract';
import { reportForEditor, SupportService, type ReportAuthority, type SupportIo } from '@/features/technicalReports/service';

const profile = 'a'.repeat(64), anotherProfile = 'b'.repeat(64);
const accountId = 'c'.repeat(51) + 'q';
const operationId = '12'.repeat(16), deviceId = '34'.repeat(16);
const payload = {
  schema_version:1, report_id:'56'.repeat(16), app:'hajj',
  build:'11.9.1', platform:'android', category:'registration', description:'Synthetic registration result',
};
const wire = reportWire(payload)!;
const receipt = { status:'received', report_id:payload.report_id, submission_digest:submissionDigest(wire) };

function fixture() {
  let current = profile;
  let permitted = true;
  let time = 100_000;
  let failure = false;
  const data = new Map<string,string>();
  const post = jest.fn<Promise<unknown>,Parameters<ReportAuthority['send']>>(async () => receipt);
  const authority: ReportAuthority = { accountId, profileKey:profile, send:post };
  const io: SupportIo = {
    profile:async () => current,
    get:async key => data.get(key) ?? null,
    set:async (key,value) => { if (failure) throw Error('Disk issue'); data.set(key,value); },
    now:() => time, jitter:() => 0, allowed:async () => permitted, authority:() => authority,
  };
  const service = new SupportService(io);
  const attempt = { accountId, operationId, deviceId };
  const registration = { account_id:accountId, operationId, device_id:deviceId, account_status:'REGISTERED' };
  const register = async () => {
    await service.noteRegistrationQueued(profile,attempt);
    expect(await service.confirmRegistration(profile,registration)).toBe(true);
  };
  return {service,post,registration,attempt,register,data,authority,
    restart:() => new SupportService(io),
    profile:(key:string) => { current = key; },
    online:(ready:boolean) => { permitted = ready; },
    disk:(broken:boolean) => { failure = broken; },
    advance:(ms:number) => { time += ms; },
  };
}

it('sends precisely the allowlisted preview and rejects technical fields which can expose privacy', () => {
  expect(JSON.parse(wire)).toEqual(payload);
  expect(reportWire(Object.fromEntries(Object.entries(payload).reverse()))).toBe(wire);
  for (const forbidden of ['chat','attachments','key','token','account_id','raw_log','identity_document','recovery']) {
    expect(reportWire({...payload,[forbidden]:'SYNTHETIC-PRIVATE-MARKER'})).toBeNull();
  }
  expect(reportWire({...payload,description:'😀'.repeat(151)})).toBeNull();
  expect(reportWire({...payload,description:'x\u202Ey'})).toBeNull();
  expect(reportWire({...payload,description:'x\ud800y'})).toBeNull();
  expect(reportWire({...payload,description:'x\ty'})).toBeNull();
  expect(readReport(wire.replace('{','{"schema_version":0,'))).toBeNull();
  expect(received(wire,{...receipt,extra:true})).toBe(false);
});

it('includes only explicitly selected coarse connectivity in the exact preview and receipt digest', () => {
  const diagnostics = reportConnectivity(true, false);
  expect(diagnostics).toEqual({ network: 'local_only' });
  const selected = { ...payload, category: 'nearby', diagnostics };
  const preview = reportWire(selected)!;
  expect(readReport(preview)).toEqual(selected);
  expect(received(preview,receipt)).toBe(false);
  expect(received(preview,{ ...receipt, submission_digest:submissionDigest(preview) })).toBe(true);
  expect(reportWire({ ...selected, diagnostics: { ...diagnostics, ssid: 'hidden' } })).toBeNull();
  expect(reportWire({ ...selected, diagnostics: { network: 'private-ip-address' } })).toBeNull();
  expect(readReport(preview.replace('"local_only"', '"offline","network":"local_only"'))).toBeNull();
  expect(reportConnectivity(false,true)).toEqual({ network:'offline' });
  expect(reportConnectivity(null,true)).toEqual({ network:'unknown' });
});

it('removes metadata from the displayed screenshot and binds its exact bytes to consent', () => {
  const unclean = base64ToBytes('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADnRFWHRoaWRkZW4AcHJpdmF0ZSrnlVYAAAAMSURBVHicY/jPwAAAAwEBAMn+ku8AAAAASUVORK5CYII=');
  expect(parseScreenshotPng(unclean)).toBeNull();
  const sanitized = parseScreenshotPng(unclean,true);
  expect(sanitized).not.toBeNull();
  const data = bytesToBase64(sanitized!.normalized);
  expect(data).toBe('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC');
  const screenshot = { mime:'image/png', data };
  const preview = reportWire({ ...payload, screenshot })!;
  expect(readReport(preview)?.screenshot).toEqual(screenshot);
  expect(received(preview,receipt)).toBe(false);
  expect(received(preview,{...receipt,submission_digest:submissionDigest(preview)})).toBe(true);
  expect(reportWire({ ...payload, screenshot: { ...screenshot, mime:'image/svg+xml' } })).toBeNull();
  expect(reportWire({ ...payload, screenshot: { ...screenshot, data:'A'.repeat(400_000) } })).toBeNull();
});

it('requires a matching deletion confirmation and drops private local report content', async () => {
  const f = fixture();
  await f.register();
  const remove = jest.fn(async (_id:string,_signal:AbortSignal):Promise<unknown> => ({
    report_id:payload.report_id,status:'deleted',
  }));
  f.authority.deleteReport = remove;
  await f.service.authorize(profile,wire,'connected');
  expect(await f.service.deleteReceived(profile,wire)).toBe(false);
  expect(remove).not.toHaveBeenCalled();
  await f.service.sendDue(profile);
  f.online(false);
  expect(await f.restart().deleteReceived(profile,wire)).toBe(false);
  expect(remove).not.toHaveBeenCalled();
  f.online(true);
  remove.mockResolvedValueOnce({report_id:'aa'.repeat(16),status:'deleted'});
  expect(await f.restart().deleteReceived(profile,wire)).toBe(false);
  expect((await f.service.view(profile)).report?.phase).toBe('received');
  expect(await f.restart().deleteReceived(profile,wire)).toBe(true);
  const report = (await f.restart().view(profile)).report!;
  expect(report.phase).toBe('deleted');
  expect(readReport(report.wire)?.description).toBeUndefined();
  await expect(f.service.authorize(profile,wire,'now')).rejects.toThrow('Report ID already used');
  await f.service.sendDue(profile);
  expect(f.post).toHaveBeenCalledTimes(1);
});

it('keeps draft/export available for unregistered profiles with no upload on reconnect', async () => {
  const f = fixture();
  await f.service.saveDraft(profile,wire);
  expect(await f.restart().view(profile)).toMatchObject({status:'offline',available:false,report:{wire,phase:'draft'}});
  await expect(f.service.authorize(profile,wire,'connected')).rejects.toThrow('Authenticated submission unavailable');
  await f.restart().sendDue(profile);
  expect(f.post).not.toHaveBeenCalled();
});

it('keeps registration independent of reachability, username outcome and report-store failures', async () => {
  const f = fixture();
  await f.service.noteRegistrationQueued(profile,f.attempt);
  expect(await f.service.accountStatus(profile)).toBe('pending');
  for (const wrong of [
    {...f.registration,operationId:'ff'.repeat(16)},
    {...f.registration,account_id:'a'.repeat(52)},
    {...f.registration,device_id:'ff'.repeat(16)},
    {...f.registration,account_status:'RECOVERY_PENDING'},
  ]) expect(await f.service.confirmRegistration(profile,wrong)).toBe(false);
  f.disk(true);
  await expect(f.service.confirmRegistration(profile,f.registration)).rejects.toThrow('Disk issue');
  f.disk(false);
  expect(await f.restart().accountStatus(profile)).toBe('pending');
  const response = {...f.registration,username:{result:'conflict'}};
  expect(await f.service.confirmRegistration(profile,response)).toBe(true);
  f.online(false);
  await f.service.noteRegistrationQueued(profile,f.attempt);
  f.data.set('technical-report.v1.'+profile,'damaged draft');
  expect(await f.restart().accountStatus(profile)).toBe('registered');
  f.profile(anotherProfile);
  expect(await f.restart().accountStatus(anotherProfile)).toBe('offline');
  await expect(f.restart().accountStatus(profile)).rejects.toThrow('Profile unavailable');
});

it('does not send changed preview or account data and accepts only the matching digest', async () => {
  const f = fixture();
  await f.register();
  await f.service.authorize(profile,wire,'connected');
  const edited = reportWire({...payload,description:'different description'})!;
  await expect(f.service.authorize(profile,edited,'now')).rejects.toThrow('Cancel pending');
  f.post.mockResolvedValueOnce({...receipt,submission_digest:'0'.repeat(64)});
  await f.service.sendDue(profile);
  expect(f.post.mock.calls[0]?.[0]).toBe(wire);
  expect((await f.service.view(profile)).report?.phase).toBe('pending');
  f.advance(15_000);
  await f.restart().sendDue(profile);
  expect(f.post.mock.calls.map(([body]) => body)).toEqual([wire,wire]);
  expect((await f.restart().view(profile)).report?.phase).toBe('received');
});

it('recovers one exact submission after process restart and a lost acknowledgement', async () => {
  const f = fixture();
  await f.register();
  const persistedByServer = new Set<string>();
  f.post.mockImplementationOnce(async body => { persistedByServer.add(body); throw Error('Response lost'); });
  await f.service.authorize(profile,wire,'connected');
  await f.service.sendDue(profile);
  expect((await f.restart().view(profile)).report?.phase).toBe('pending');
  f.advance(20_000);
  f.post.mockImplementationOnce(async body => { persistedByServer.add(body); return receipt; });
  await f.restart().sendDue(profile);
  expect(persistedByServer.size).toBe(1);
  expect((await f.restart().view(profile)).report?.phase).toBe('received');
});

it('keeps Send now single-attempt across reconnect until the user explicitly retries', async () => {
  const f = fixture();
  await f.register();
  await f.service.authorize(profile,wire,'now');
  await f.service.sendDue(profile);
  expect(f.post).not.toHaveBeenCalled();
  await f.service.sendDue(profile,true);
  expect(f.post).toHaveBeenCalledTimes(1);
});

it('does not dispatch after priority changes or let a second profile inherit an approved request', async () => {
  const f = fixture();
  await f.register();
  await f.service.authorize(profile,wire,'connected');
  f.online(false);
  await Promise.all(Array.from({length:20},() => f.service.sendDue(profile)));
  expect(f.post).not.toHaveBeenCalled();
  expect((await f.restart().view(profile)).report).toMatchObject({attempts:0,phase:'pending'});
  f.online(true);
  f.profile(anotherProfile);
  await expect(f.service.sendDue(profile)).rejects.toThrow('Profile unavailable');
  await f.service.sendDue(anotherProfile);
  expect(f.post).not.toHaveBeenCalled();
});

it('cancels an in-flight transport, keeps the uncertain outcome and never retries it', async () => {
  const f = fixture();
  await f.register();
  await f.service.authorize(profile,wire,'connected');
  let started!: (signal:AbortSignal) => void;
  const start = new Promise<AbortSignal>(resolve => { started = resolve; });
  f.post.mockImplementationOnce((_body,signal) => {
    started(signal);
    return new Promise(() => {});
  });
  const attempting = f.service.sendDue(profile);
  const signal = await start;
  await f.service.cancel(profile,wire);
  await attempting;
  expect(signal.aborted).toBe(true);
  expect((await f.restart().view(profile)).report).toMatchObject({phase:'cancelled',attempted:true});
  f.advance(24_000);
  await f.restart().sendDue(profile);
  expect(f.post).toHaveBeenCalledTimes(1);
});

it('expires only the report and caps scheduled attempts when the connection repeatedly fails', async () => {
  const f = fixture();
  await f.register();
  await f.service.authorize(profile,wire,'connected');
  f.post.mockRejectedValue(Error('No receipt'));
  for (let retry=0; retry<7; retry++) {
    await f.service.sendDue(profile);
    f.advance(200_000);
  }
  expect(f.post).toHaveBeenCalledTimes(4);
  f.advance(8 * 86_400_000);
  expect(await f.restart().view(profile)).toMatchObject({status:'registered',report:null});
});


it('ignores a late refresh of a cancelled report after the editor starts a new draft', async () => {
  const f = fixture();
  await f.register();
  await f.service.authorize(profile,wire,'connected');
  await f.service.cancel(profile,wire);
  const late = (await f.restart().view(profile)).report;
  expect(late?.phase).toBe('cancelled');
  expect(reportForEditor(late,'a0'.repeat(16))).toBeNull();
  expect(reportForEditor(late,payload.report_id)?.phase).toBe('cancelled');
});
