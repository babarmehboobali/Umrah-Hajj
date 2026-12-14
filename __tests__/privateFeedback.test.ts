import { canAcknowledgeRead, showRead, applyPrivateReads } from '@/features/nearby/friendRead';
import { attachmentBuildEnabled } from '@/features/nearby/nativeAttachmentGate';
import { senderLabel } from '@/mesh/bubbleLabels';
const row = {id:'A-test',mine:true,text:'text',ts:12,st:'sent' as const,requestsRead:true,fs:true};

test('receipt never advances the delivery status or overwrites another message',()=>{
  const list=[row,{...row,id:'other'}];
  const updated=applyPrivateReads(list,[row.id]);
  expect(showRead(updated[0]!)).toBe(false);
  expect(updated[0]!.st).toBe('sent');
  expect(showRead({...updated[0]!,st:'delivered'})).toBe(true);
  expect(showRead({...updated[0]!,st:'delivered',ed:7})).toBe(false);
  expect(updated[1]).toBe(list[1]);
  expect(applyPrivateReads(updated,[row.id])).toBe(updated);
  expect(canAcknowledgeRead({...row,mine:false})).toBe(true);
  expect(canAcknowledgeRead(row)).toBe(false);
});
test('legacy, system, deleted, edited and unsolicited ids never generate blue ticks',()=>{
  for(const change of [{fs:false},{sys:'added' as const},{del:true},{ed:200},{requestsRead:false}]) {
    const list=[{...row,...change}];
    expect(applyPrivateReads(list,[row.id])).toBe(list);
    expect(canAcknowledgeRead({...list[0]!,mine:false})).toBe(false);
  }
});
test('same-name contacts remain distinct',()=>{
  expect(senderLabel('Amina',1245,'Amina','Me')).toBe('Amina · 1245');
  expect(senderLabel('ارشد',1245,'Me','Me')).toBe('ارشد');
});
test('native transfer defaults only to the exact isolated QA package and honors a build veto',()=>{
  const qa='com.smartpathapps.umrahoffline.qa';
  expect(attachmentBuildEnabled(undefined,qa)).toBe(true);
  expect(attachmentBuildEnabled('0',qa)).toBe(false);
  for (const name of [undefined,'test.qa',qa.slice(0,-3)]) expect(attachmentBuildEnabled(undefined,name)).toBe(false);
});
import { formatPrivateLocation } from '@/features/nearby/formatPrivateLocation';
test('approximate draft contains no hidden precise coordinates',()=>{
  expect(formatPrivateLocation(21.422543,39.826168,true)).toBe('📍 ≈ 21.42, 39.83');
  expect(formatPrivateLocation(21.422543,39.826168,false)).toBe('📍 21.42254, 39.82617');
  expect(formatPrivateLocation(NaN,0,true)).toBeNull();
  expect(formatPrivateLocation(1,182,true)).toBeNull();
});
