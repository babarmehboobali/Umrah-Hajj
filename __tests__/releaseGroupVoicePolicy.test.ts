jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: null } }), { virtual: true });
import Constants from 'expo-constants';
import { groupLiveVoiceEnabled } from '@/config/liveVoice';

type TestConfig = { android?: { package?: string }; extra?: { groupLiveVoiceEnabled?: unknown } };
const config = Constants as unknown as { expoConfig: TestConfig | null };

afterEach(() => { config.expoConfig = null; });

it.each<TestConfig | null>([
  null,
  {},
  { extra: { groupLiveVoiceEnabled: true } },
  { android: { package: 'com.smartpathapps.umrahoffline' } },
  { android: { package: 'com.smartpathapps.umrahoffline' }, extra: { groupLiveVoiceEnabled: 'true' } },
  { android: { package: 'com.smartpathapps.umrahoffline.qa' }, extra: { groupLiveVoiceEnabled: true } },
])('keeps group live voice disabled for %j', candidate => {
  config.expoConfig = candidate;
  expect(groupLiveVoiceEnabled()).toBe(false);
});

it('retains the explicit production capability', () => {
  config.expoConfig = { android: { package: 'com.smartpathapps.umrahoffline' }, extra: { groupLiveVoiceEnabled: true } };
  expect(groupLiveVoiceEnabled()).toBe(true);
});
