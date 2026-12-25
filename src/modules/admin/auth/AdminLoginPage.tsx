import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from './useAuth';
import { useNavigate } from 'react-router-dom';
import { SIGNED_IN_MARKER, useAuthStore } from '../../../store/authStore';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { BrandLogo } from '../../../components/BrandLogo';
import AuthShell from '../../../components/AuthShell';
import Button from '../../../components/ui/Button';
import Input from '../../../components/ui/Input';

const EMAIL_RE = /^[a-zA-Z0-9._%-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

const POINTS = [
  'Manage agents and insurance companies',
  'Upload many clients at once for an agent',
  'Review access requests and messages',
  'Keep LIC plans and premium rates up to date',
];

const AdminLoginPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const { login, loading, error } = useAuth();
  const { isAuthenticated, logout } = useAuthStore();
  const navigate = useNavigate();

  useEffect(() => {
    // A marker left with no live session (restore failed): clear it.
    const hasDanglingSession = localStorage.getItem(SIGNED_IN_MARKER) === '1';
    if (hasDanglingSession && !isAuthenticated && !useAuthStore.getState().isRestoring) {
      logout();
    }
  }, [isAuthenticated, logout]);

  const validate = (): boolean => {
    let emailProblem = '';
    if (!email.trim()) emailProblem = 'Email is required.';
    else if (!EMAIL_RE.test(email.trim())) emailProblem = 'Please enter a valid email address.';

    let passwordProblem = '';
    if (!password) passwordProblem = 'Password is required.';
    else if (password.length < 6) passwordProblem = 'Password must be at least 6 characters.';

    setEmailError(emailProblem);
    setPasswordError(passwordProblem);
    // Put the cursor in the first field that needs fixing.
    if (emailProblem) emailRef.current?.focus();
    else if (passwordProblem) passwordRef.current?.focus();
    return !emailProblem && !passwordProblem;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    const ok = await login(email.trim(), password);
    if (ok) {
      /**
       * Go to the landing page BY NAME, not to "/".
       *
       * "/" is not a route in the authenticated tree — it was only ever handled
       * by the catch-all `<Route path="*" element={<Navigate to="/overview" />}>`
       * in App.tsx, and relying on that made login a race it lost:
       *
       *   1. login() flips isAuthenticated, App swaps in the authenticated
       *      <Routes>, the catch-all mounts and redirects to /overview;
       *   2. this handler resumes after its await and pushes "/" back on top;
       *   3. the catch-all route element is reused rather than remounted, so
       *      <Navigate>'s effect does not fire a second time.
       *
       * The result was a blank page at "/" after every successful sign-in —
       * authenticated, with a valid token, and nothing rendered. Naming the
       * destination removes the bounce entirely.
       */
      navigate('/overview', { replace: true });
    }
  };

  if (isAuthenticated) return null;

  return (
    <main className="flex min-h-dvh items-center bg-surface-50 px-4 py-6">
      <AuthShell title="Manage agents, clients and the website" points={POINTS}>
        <BrandLogo className="mb-6 h-16 w-auto self-start" />
        <h1 className="text-2xl font-semibold text-slate-900">Admin sign in</h1>
        <p className="mt-1 text-sm text-slate-600">For administrators only. Enter your email and password.</p>

        <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
          {error && (
            <div role="alert" className="flex items-start gap-3 rounded-[var(--radius-control)] border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-800">
              <AlertCircle size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
              {error}
            </div>
          )}

          <div>
            <label htmlFor="admin-email" className="mb-1.5 block text-sm font-medium text-slate-700">
              Email <span aria-hidden="true" className="text-rose-700">*</span>
            </label>
            <Input
              ref={emailRef}
              id="admin-email"
              type="email"
              size="lg"
              required
              value={email}
              onChange={(e) => { setEmail(e.target.value); if (emailError) setEmailError(''); }}
              placeholder="you@company.com"
              autoComplete="email"
              aria-invalid={emailError ? true : undefined}
              aria-describedby={emailError ? 'admin-email-error' : undefined}
              className={emailError ? 'border-rose-600!' : undefined}
            />
            {emailError && <p id="admin-email-error" role="alert" className="mt-1.5 text-xs font-medium text-rose-700">{emailError}</p>}
          </div>

          <div>
            <label htmlFor="admin-password" className="mb-1.5 block text-sm font-medium text-slate-700">
              Password <span aria-hidden="true" className="text-rose-700">*</span>
            </label>
            <div className="relative">
              <Input
                ref={passwordRef}
                id="admin-password"
                type={showPw ? 'text' : 'password'}
                size="lg"
                required
                value={password}
                onChange={(e) => { setPassword(e.target.value); if (passwordError) setPasswordError(''); }}
                onKeyUp={(e) => setCapsLock(e.getModifierState('CapsLock'))}
                onBlur={() => setCapsLock(false)}
                placeholder="••••••••••••"
                autoComplete="current-password"
                aria-invalid={passwordError ? true : undefined}
                aria-describedby={passwordError ? 'admin-password-error' : capsLock ? 'admin-password-hint' : undefined}
                className={passwordError ? 'border-rose-600! pr-12' : 'pr-12'}
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-surface-100 hover:text-slate-700 pointer-coarse:h-11 pointer-coarse:w-11"
                aria-label={showPw ? 'Hide password' : 'Show password'}
              >
                {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {passwordError && <p id="admin-password-error" role="alert" className="mt-1.5 text-xs font-medium text-rose-700">{passwordError}</p>}
            {capsLock && !passwordError && <p id="admin-password-hint" className="mt-1.5 text-xs text-slate-600">Caps Lock is on.</p>}
          </div>

          <Button type="submit" size="lg" isLoading={loading} className="w-full">
            {loading ? 'Signing in…' : 'Sign In'}
          </Button>
        </form>

        <p className="mt-4 text-sm text-slate-600">Forgot your password? Contact the person who manages this system.</p>
      </AuthShell>
    </main>
  );
};

export default AdminLoginPage;
