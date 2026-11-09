import RequestAccessScreen from '@/components/RequestAccessScreen';

// Public (outside the (dashboard) auth guard): S6.4 Request access, R-19 amended.
export const metadata = { title: 'Request access · SafeWatch Instructor Portal' };

export default function RequestAccessPage() {
  return <RequestAccessScreen />;
}
