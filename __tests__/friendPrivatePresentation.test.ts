import { readFileSync } from 'fs';
import { join } from 'path';
const read = (file: string) => readFileSync(join(__dirname,'..',file),'utf8');
const chat = read('app/(modals)/friend-chat.tsx');
const people = read('app/(modals)/friends.tsx');
test('a private bubble names its local sender and disambiguates a same-name peer', () => {
  expect(chat).toContain('friendMessageAuthor');
  expect(chat).toContain('senderLabel(');
  expect(chat).toContain('s.profile.displayName');
});
test('friends use live friend presence and do not squeeze the name between actions', () => {
  expect(people).toContain('useFriendLiveFn()');
  const list = people.slice(people.indexOf('friends.map((f)'));
  expect(list).toContain('friendOptions');
  expect(list).toContain('confirmBlock(f.userId, f.memberId, f.displayName)');
  expect(list).toContain('confirmRemove(f.userId, f.displayName)');
  expect(list.indexOf('styles.friendActions')).toBeGreaterThan(0);
  expect(list.slice(0,list.indexOf('styles.friendActions'))).not.toContain('<CallButton');
});
test('delivery and actual read indicators are independent', () => {
  expect(chat).toContain('strings.tickReadA11y');
  expect(chat).toContain('strings.tickDeliveredA11y');
  expect(chat).toContain('onViewableItemsChanged');
});
test('Hajj call action stays present for friends and checks the private route at tap time', () => {
  expect(chat).toContain('testID="friendPrivateCall"');
  expect(chat).not.toContain('friendCallPlanFor(');
  const actions=read('src/features/call/callActions.ts');
  expect(actions).toContain('requirePrivate: true');
  expect(actions).toContain("plan.route !== 'friend'");
  expect(actions).toContain('callEngine.dialFriend(');
  expect(people).toContain('startFriendCallFlow(f.userId, f.memberId, f.displayName)');
});
test('Hajj offers camera, library, one-shot location, file, voice and emoji',()=>{
  const media=read('src/components/chat/NativeFriendMediaActions.tsx');
  expect(chat).toContain('<EmojiPanel');
  expect(chat).toContain('friendLocation');
  expect(media).toContain("photo('camera')");
  expect(media).toContain("photo('library')");
  expect(media).toContain('friendNativeVoice');
  expect(chat).toContain('<DirectAttachmentPanel');
});

test('private media is inline with a sender, validated image and explicit media controls',()=>{
  const panel=read('src/components/chat/DirectAttachmentPanel.tsx');
  expect(chat).toContain('DirectAttachmentBubble');
  expect(chat).toContain('threadActionDeleteForMe');
  expect(panel).toContain('inlineVerifiedPhoto');
  expect(panel).toContain('video/*');
  expect(panel).toContain('audio/*');
  expect(panel).toContain('readNativeAttachment(peer,item.id,item.mine)');
  expect(panel).toContain('accessibilityRole="progressbar"');
});
