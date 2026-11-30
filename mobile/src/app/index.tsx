import { Redirect } from 'expo-router';

/** The adult app has no marketing landing page. Every fresh launch starts at
 * sign-in; the auth guard then sends an existing session to the workspace. */
export default function Index() {
  return <Redirect href="/login" />;
}
