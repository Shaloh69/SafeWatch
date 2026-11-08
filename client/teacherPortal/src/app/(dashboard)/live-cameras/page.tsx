import { redirect } from 'next/navigation';

// R-14/R-18: no live view. The old Live Cameras route now goes to Replays.
export default function Page() {
  redirect('/replays');
}
