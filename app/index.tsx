import { Redirect } from 'expo-router';
import { useAppStore } from '@/store/useAppStore';

export default function IndexRoute() {
  const onboardingComplete = useAppStore((s) => s.onboardingComplete);
  return <Redirect href={onboardingComplete ? '/(tabs)/chat' : '/onboarding'} />;
}
