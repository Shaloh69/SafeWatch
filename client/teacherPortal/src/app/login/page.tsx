'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import Cookies from 'js-cookie';
import { toast } from 'sonner';
import AuroraBackground from '@/components/AuroraBackground';

type FormState = 'idle' | 'submitting' | 'error' | 'success';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail]         = useState('');
  const [password, setPassword]   = useState('');
  const [state, setState]         = useState<FormState>('idle');
  const [errorMessage, setErrorMessage] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setState('submitting');
    setErrorMessage('');
    try {
      const { data } = await axios.post(
        `${process.env.NEXT_PUBLIC_API_URL}/api/auth/teacher/login`,
        { email, password }
      );
      Cookies.set('token', data.token, { expires: 1 });
      Cookies.set('user',  JSON.stringify(data.user), { expires: 1 });
      setState('success');
      // Brief success state before navigating. Once page transitions exist
      // (SAFEWATCH_DESIGN_AND_HOSTING.md §5 step 5) this carries into that
      // pattern -- for now it's still a plain router.push, never a hard reload.
      setTimeout(() => router.push('/dashboard'), 500);
    } catch {
      setState('error');
      setErrorMessage('Invalid email or password');
      toast.error('Invalid email or password');
    }
  }

  const disabled = state === 'submitting' || state === 'success';

  return (
    <div className="relative min-h-screen flex items-center justify-center overflow-hidden bg-canvas">
      <AuroraBackground />

      <div className="relative z-10 bg-white/10 backdrop-blur-xl border border-white/20 p-8 rounded-2xl shadow-2xl w-full max-w-sm mx-4">
        <h1 className="text-2xl font-bold text-foreground mb-1">SafeWatch</h1>
        <p className="text-sm text-foreground-muted mb-6">Teacher Portal</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <input type="email" placeholder="Email" required value={email} disabled={disabled}
            onChange={e => setEmail(e.target.value)}
            className="w-full bg-white/5 border border-white/20 text-foreground placeholder:text-foreground-muted rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent-500 disabled:opacity-50" />
          <input type="password" placeholder="Password" required value={password} disabled={disabled}
            onChange={e => setPassword(e.target.value)}
            className="w-full bg-white/5 border border-white/20 text-foreground placeholder:text-foreground-muted rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent-500 disabled:opacity-50" />

          {state === 'error' && (
            <p className="text-sm text-noncompliant" role="alert">{errorMessage}</p>
          )}

          <button type="submit" disabled={disabled}
            className="w-full bg-accent-500 text-white py-2 rounded-lg text-sm font-medium hover:bg-accent-600 disabled:opacity-50 flex items-center justify-center gap-2">
            {state === 'submitting' && (
              <span className="h-4 w-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
            )}
            {state === 'success' ? 'Signed in ✓' : state === 'submitting' ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
