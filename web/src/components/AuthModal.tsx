import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, MessageCircle, ShieldCheck } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { COUNTRY_CODES, isValidNormalizedPhone, normalizePhone } from '../lib/phone';
import { dataService } from '../lib/dataService';
import type { UserProfile } from '../types';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: UserProfile) => void;
  defaultMode?: 'login' | 'register';
}

export function AuthModal({
  open,
  onClose,
  onAuthenticated,
  defaultMode = 'login',
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>(defaultMode);
  const [countryCode, setCountryCode] = useState('60');
  const [phoneInput, setPhoneInput] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const normalized = normalizePhone(phoneInput, countryCode);
    if (!isValidNormalizedPhone(normalized)) {
      setError('Please enter a valid WhatsApp phone number (e.g. 012-345 6789).');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      const user =
        mode === 'register'
          ? await dataService.signUpWithPhone(normalized, password, displayName)
          : await dataService.signInWithPhone(normalized, password);
      setPassword('');
      onAuthenticated(user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoAdminLogin = async () => {
    setError('');
    setLoading(true);
    try {
      const user = await dataService.signInWithPhone('601169567098', 'admin123');
      onAuthenticated(user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={mode === 'login' ? 'Sign In with Phone' : 'Quick Phone Sign Up'}
      subtitle="Just your WhatsApp number + password so we can confirm payment & shipping easily"
      titleId="auth-modal-title"
      maxWidthClass="max-w-md"
    >
      <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setError('');
          }}
          className={`min-h-11 rounded-lg text-sm font-semibold transition ${
            mode === 'login'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('register');
            setError('');
          }}
          className={`min-h-11 rounded-lg text-sm font-semibold transition ${
            mode === 'register'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          New Account
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="auth-phone" className="block text-sm font-semibold text-slate-800">
            WhatsApp Phone Number <span className="text-rose-600" aria-hidden="true">*</span>
          </label>
          <p id="auth-phone-hint" className="mt-0.5 text-xs text-slate-500">
            For Malaysia, enter 012-3456789 directly. No SMS code needed.
          </p>
          <div className="mt-1.5 flex gap-2">
            <select
              aria-label="Country code"
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
              className="min-h-12 w-36 shrink-0 rounded-xl border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-rose-600"
            >
              {COUNTRY_CODES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
            <input
              id="auth-phone"
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="next"
              required
              autoFocus
              aria-describedby="auth-phone-hint"
              placeholder="012-345 6789"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              className="min-h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3.5 text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-rose-600"
            />
          </div>
        </div>

        {mode === 'register' && (
          <div>
            <label htmlFor="auth-name" className="block text-sm font-semibold text-slate-800">
              Your Name (Optional)
            </label>
            <input
              id="auth-name"
              name="fullname"
              type="text"
              autoComplete="name"
              enterKeyHint="next"
              placeholder="e.g. Alex Tan"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="mt-1.5 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-rose-600"
            />
          </div>
        )}

        <div>
          <label htmlFor="auth-password" className="block text-sm font-semibold text-slate-800">
            Password <span className="text-rose-600" aria-hidden="true">*</span>
          </label>
          <p id="auth-pw-hint" className="mt-0.5 text-xs text-slate-500">
            Minimum 6 characters. Browser password autofill is supported.
          </p>
          <div className="relative mt-1.5">
            <input
              id="auth-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              minLength={6}
              enterKeyHint="done"
              required
              aria-describedby="auth-pw-hint"
              placeholder="At least 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-slate-300 bg-white py-2.5 ps-3.5 pe-12 text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-rose-600"
            />
            <button
              type="button"
              aria-pressed={showPassword}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute inset-y-1 end-1 flex w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-700"
          >
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="min-h-12 w-full rounded-xl bg-rose-600 px-4 text-base font-bold text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-60"
        >
          {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account & Sign In'}
        </button>

        <div className="flex items-start gap-2 rounded-xl bg-emerald-50/80 px-3.5 py-2.5 text-xs text-emerald-900">
          <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>Forgot your password? Message us on WhatsApp anytime and we will help you reset it.</span>
        </div>

        {!dataService.isLiveMode() && (
          <div className="border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={handleDemoAdminLogin}
              disabled={loading}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-semibold text-slate-800 transition hover:bg-slate-100"
            >
              <ShieldCheck className="h-4 w-4 text-rose-600" />
              Local Demo Shortcut: Sign In as Admin (011-6956 7098)
            </button>
          </div>
        )}
      </form>
    </ModalDialog>
  );
}
