import { LoadingScreen } from '@/components/StatusScreens';

/** Landing spot when the browser returns from Google; the sign-in itself finishes in the app. */
export default function AuthCallback() {
  return <LoadingScreen />;
}
