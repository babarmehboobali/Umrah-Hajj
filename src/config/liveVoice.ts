import Constants from 'expo-constants';

/** Group live voice is an explicit production capability. Private and unknown builds fail closed. */
export function groupLiveVoiceEnabled(): boolean {
  const config = Constants.expoConfig;
  return config?.extra?.groupLiveVoiceEnabled === true &&
    config?.android?.package === 'com.smartpathapps.umrahoffline';
}
