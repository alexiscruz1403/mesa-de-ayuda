import { redirect } from 'next/navigation';

/** The app starts at the login; the proxy sends whoever is already signed in to their home. */
export default function RootPage() {
  redirect('/login');
}
