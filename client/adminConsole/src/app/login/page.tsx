import LoginScreen from '@/components/LoginScreen';

export default function LoginPage() {
  return <LoginScreen appLabel="Admin Console" loginPath="/api/auth/admin/login" />;
}
