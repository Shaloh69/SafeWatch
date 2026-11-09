import LoginScreen from '@/components/LoginScreen';

export default function LoginPage() {
  return <LoginScreen appLabel="Instructor Portal" loginPath="/api/auth/teacher/login" requestAccessHref="/request-access" />;
}
