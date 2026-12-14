import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import {
  AuthApiError,
  loginWithGoogle,
  loginWithPassword,
  type AuthConfigResponse,
  type AuthUser,
} from '../auth/authClient';
import { loadGoogleIdentityScript } from '../auth/googleIdentity';
import type { AppTheme } from '../dtf/types';

interface LoginScreenProps {
  authConfig: AuthConfigResponse | null;
  configError: string | null;
  initialNotice?: string | null;
  theme: AppTheme;
  onChangeTheme: (theme: AppTheme) => void;
  onAuthenticated: (user: AuthUser) => void;
  onNavigate?: (path: string) => void;
}

function formatLoginError(err: unknown): string {
  if (err instanceof AuthApiError) {
    switch (err.code) {
      case 'INVALID_CREDENTIALS':
        return 'Invalid email or password.';
      case 'ACCOUNT_NOT_SUBSCRIBED':
        return 'This Google account is not an active subscriber. Public sign-up is disabled.';
      case 'SUBSCRIPTION_INACTIVE':
        return 'Your subscription is inactive. Contact an administrator to reactivate access.';
      case 'SUBSCRIPTION_EXPIRED':
        return 'Your subscription has expired. Contact an administrator to renew access.';
      case 'GOOGLE_EMAIL_UNVERIFIED':
        return 'Your Google email address must be verified before signing in.';
      case 'ACCOUNT_MISMATCH':
        return 'This email is linked to a different Google identity. Contact an administrator.';
      case 'RATE_LIMITED':
        return 'Too many sign-in attempts. Please wait a few minutes and try again.';
      case 'GOOGLE_NOT_CONFIGURED':
        return 'Google Sign-In is not configured yet. Set GOOGLE_CLIENT_ID in .env.';
      default:
        return err.message;
    }
  }
  if (err instanceof Error) return err.message;
  return 'Could not sign in. Please retry.';
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  authConfig,
  configError,
  initialNotice,
  theme,
  onChangeTheme,
  onAuthenticated,
  onNavigate,
}) => {
  const emailId = useId();
  const passwordId = useId();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleScriptError, setGoogleScriptError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialNotice ?? null);

  const googleBtnHostRef = useRef<HTMLDivElement>(null);
  const onAuthRef = useRef(onAuthenticated);
  onAuthRef.current = onAuthenticated;

  useEffect(() => {
    if (initialNotice) {
      setErrorMessage(initialNotice);
    }
  }, [initialNotice]);

  useEffect(() => {
    const clientId = authConfig?.googleClientId;
    if (!authConfig?.googleEnabled || !clientId || !googleBtnHostRef.current) {
      return;
    }

    let cancelled = false;
    setGoogleScriptError(null);

    loadGoogleIdentityScript()
      .then((gsi) => {
        if (cancelled || !googleBtnHostRef.current) return;
        googleBtnHostRef.current.innerHTML = '';
        gsi.initialize({
          client_id: clientId,
          callback: async (response) => {
            if (!response.credential) {
              setErrorMessage('Google sign-in did not return a credential.');
              return;
            }
            setErrorMessage(null);
            setGoogleLoading(true);
            try {
              const user = await loginWithGoogle(response.credential);
              onAuthRef.current(user);
            } catch (err) {
              setErrorMessage(formatLoginError(err));
            } finally {
              setGoogleLoading(false);
            }
          },
        });
        const containerWidth = Math.min(340, Math.max(240, googleBtnHostRef.current.clientWidth || 320));
        gsi.renderButton(googleBtnHostRef.current, {
          theme: theme === 'dark' ? 'filled_black' : 'outline',
          size: 'large',
          text: 'signin_with',
          shape: 'rectangular',
          logo_alignment: 'left',
          width: containerWidth,
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setGoogleScriptError(err instanceof Error ? err.message : 'Could not load Google Sign-In.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authConfig?.googleEnabled, authConfig?.googleClientId, theme]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || googleLoading) return;
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const user = await loginWithPassword(email.trim(), password);
      onAuthenticated(user);
    } catch (err) {
      setErrorMessage(formatLoginError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const busy = submitting || googleLoading;

  const handleLegalLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (!onNavigate || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    onNavigate(path);
  };

  return (
    <div className="min-h-[100dvh] w-full bg-[var(--bg-app)] text-[var(--text-primary)] overflow-y-auto flex flex-col">
      {/* Top Bar with Theme Toggle */}
      <div className="w-full px-4 sm:px-6 py-3 flex items-center justify-end shrink-0">
        <button
          type="button"
          onClick={() => onChangeTheme(theme === 'dark' ? 'light' : 'dark')}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          className="h-8 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>
      </div>

      {/* Centered Subscriber Sign-In Card */}
      <div className="flex-1 flex flex-col items-center justify-center px-4 pb-8 pt-2">
        <div className="w-full max-w-[400px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] shadow-2xl overflow-hidden">
          <div className="p-6 sm:p-7 space-y-5">
            {/* Brand Lockup */}
            <div className="flex flex-col items-center text-center space-y-2.5">
              <div className="inline-flex items-center gap-2.5">
                <img
                  src="/logo.png"
                  alt=""
                  aria-hidden="true"
                  className="h-9 w-auto block rounded-[4px] object-contain"
                />
                <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap leading-none">
                  <span className="text-[var(--brand-red)]">E</span>
                  <span className="text-[var(--brand-blue)]">Z</span>
                  <span className="text-[var(--text-primary)]"> DTF Studio</span>
                </span>
              </div>
              <div className="space-y-1">
                <h1 className="text-base font-semibold text-[var(--text-primary)]">
                  Subscriber Sign In
                </h1>
                <p className="text-xs text-[var(--text-muted)]">
                  Sign in with your active subscriber credentials or authorized Google account.
                </p>
              </div>
            </div>

            {/* Config / Auth Error Banner */}
            {(errorMessage || configError) && (
              <div
                role="alert"
                className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2.5 flex items-start gap-2 text-xs text-red-400"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage || configError}</span>
              </div>
            )}

            {/* Email + Password Login Form */}
            <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor={emailId}
                  className="block text-[11px] font-medium text-[var(--text-secondary)]"
                >
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[var(--text-faint)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id={emailId}
                    type="email"
                    autoComplete="email"
                    required
                    disabled={busy}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@printshop.com"
                    className="w-full h-10 pl-9 pr-3 rounded-lg bg-[var(--bg-app)] border border-[var(--border-strong)] focus:border-[#3B82F6] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-faint)] outline-none transition-colors"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={passwordId}
                  className="block text-[11px] font-medium text-[var(--text-secondary)]"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[var(--text-faint)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id={passwordId}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    disabled={busy}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full h-10 pl-9 pr-9 rounded-lg bg-[var(--bg-app)] border border-[var(--border-strong)] focus:border-[#3B82F6] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-faint)] outline-none transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full h-10 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
              </button>
            </form>

            {/* Divider */}
            <div className="relative flex items-center py-0.5">
              <div className="flex-1 border-t border-[var(--border-subtle)]" />
              <span className="px-3 text-[11px] uppercase tracking-wider text-[var(--text-faint)]">
                or
              </span>
              <div className="flex-1 border-t border-[var(--border-subtle)]" />
            </div>

            {/* Google Credential Sign-In */}
            <div className="space-y-2">
              {authConfig?.googleEnabled ? (
                <div className="flex flex-col items-center gap-2">
                  <div
                    ref={googleBtnHostRef}
                    className={`w-full flex justify-center min-h-[42px] ${
                      busy ? 'pointer-events-none opacity-60' : ''
                    }`}
                  />
                  {googleLoading && (
                    <div className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>Verifying Google credential...</span>
                    </div>
                  )}
                  {googleScriptError && (
                    <p className="text-[11px] text-amber-400 text-center">{googleScriptError}</p>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2.5 flex items-start gap-2 text-[11px] text-[var(--text-muted)] leading-relaxed">
                  <Info className="w-4 h-4 text-[#3B82F6] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-medium text-[var(--text-secondary)]">
                      Google Sign-In is not configured yet
                    </p>
                    <p className="mt-0.5">
                      Set <code className="font-mono-tabular text-[var(--text-primary)]">GOOGLE_CLIENT_ID</code> in{' '}
                      <code className="font-mono-tabular text-[var(--text-primary)]">.env</code> and restart the server to enable Google login (including Admin access).
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Strict No-Signup Footer */}
          <div className="px-6 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex items-center justify-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" />
            <span>Active subscribers only · Public sign-up is disabled</span>
          </div>
        </div>

        {/* Legal Links */}
        <div className="mt-4 flex items-center justify-center gap-3 text-[11px] text-[var(--text-muted)]">
          <a
            href="/privacy"
            onClick={(e) => handleLegalLinkClick(e, '/privacy')}
            className="hover:text-[var(--text-primary)] hover:underline transition-colors"
          >
            Privacy Policy
          </a>
          <span aria-hidden="true" className="text-[var(--border-strong)]">
            &middot;
          </span>
          <a
            href="/terms"
            onClick={(e) => handleLegalLinkClick(e, '/terms')}
            className="hover:text-[var(--text-primary)] hover:underline transition-colors"
          >
            Terms of Service
          </a>
        </div>
      </div>
    </div>
  );
};
