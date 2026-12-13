import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { App } from '../App.tsx';
import { PreviewBuildLabel } from '../components/PreviewBuildLabel.tsx';
import { StartupErrorScreen } from '../components/StartupErrorScreen.tsx';
import { StartupLoadingScreen } from '../components/StartupLoadingScreen.tsx';
import { createAuthenticatedPreviewIdentity } from '../domain/preview-identity.ts';
import type { PreviewIdentityState } from '../domain/preview-identity.ts';
import { createCanonicalAccountApi } from '../storage/canonical-account.ts';
import type { CanonicalAccountSupabaseClient } from '../storage/canonical-account.ts';
import type { AutomaticAccountBackupSupabaseClient } from '../storage/preview-account-backup.ts';

const classicUrl = 'https://steveotto.github.io/tend/';
const authStorageKey = 'tend2:preview:auth-session';

export type PreviewSession = {
  user: {
    id: string;
    email?: string;
    user_metadata?: {
      display_name?: string;
      full_name?: string;
      name?: string;
    };
  };
};
type AuthResult = { error: { message: string } | null };

function previewUserDisplayName(user: PreviewSession['user']): string | undefined {
  const metadata = user.user_metadata;
  const candidate = metadata?.display_name ?? metadata?.full_name ?? metadata?.name;
  return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : undefined;
}

export type PreviewAuthClient = {
  auth: {
    onAuthStateChange(
      callback: (event: string, session: PreviewSession | null) => void
    ): { data: { subscription: { unsubscribe: () => void } } };
    signUp(credentials: {
      email: string;
      password: string;
      options: { emailRedirectTo: string };
    }): Promise<AuthResult & {
      data?: { session: PreviewSession | null };
    }>;
    signInWithPassword(credentials: { email: string; password: string }): Promise<AuthResult & {
      data?: { session: PreviewSession | null };
    }>;
    resetPasswordForEmail(email: string, options: { redirectTo: string }): Promise<AuthResult>;
    updateUser(attributes: { password: string }): Promise<AuthResult>;
    signOut(options: { scope: 'local' }): Promise<AuthResult>;
  };
  from?: CanonicalAccountSupabaseClient['from'];
  rpc?: CanonicalAccountSupabaseClient['rpc'] & AutomaticAccountBackupSupabaseClient['rpc'];
};

export type PreviewSupabaseClientFactory = (
  url: string,
  publishableKey: string,
  options: {
    auth: {
      autoRefreshToken: true;
      detectSessionInUrl: true;
      flowType: 'pkce';
      persistSession: true;
      storage: Storage;
      storageKey: typeof authStorageKey;
    };
  }

) => PreviewAuthClient;

declare global {
  interface Window {
    supabase?: { createClient: PreviewSupabaseClientFactory };
  }
}

type PreviewIdentityHostProps = {
  accessReady?: boolean;
  supabaseUrl?: string;
  supabasePublishableKey?: string;
  clientFactory?: PreviewSupabaseClientFactory;
};

export function PreviewIdentityHost({
  accessReady = import.meta.env.VITE_PREVIEW_ACCESS_READY === 'true',
  supabaseUrl = import.meta.env.VITE_TEND_SUPABASE_URL ?? '',
  supabasePublishableKey = import.meta.env.VITE_TEND_SUPABASE_PUBLISHABLE_KEY ?? '',
  clientFactory
}: PreviewIdentityHostProps = {}) {
  const [identity, setIdentity] = useState<PreviewIdentityState>({ kind: 'pending' });
  const [authRefreshSequence, setAuthRefreshSequence] = useState(0);
  const [client, setClient] = useState<PreviewAuthClient | null>(null);
  const [authMessage, setAuthMessage] = useState('');
  const [authScreen, setAuthScreen] = useState<PreviewAuthScreen>('sign-in');
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isSigningUp, setIsSigningUp] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isRequestingReset, setIsRequestingReset] = useState(false);
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const accountBackupApi = useMemo(() => {
    if (!client?.from || !client.rpc) return undefined;
    const rpc = client.rpc.bind(client);
    return createCanonicalAccountApi({
      from: client.from.bind(client),
      rpc: client.rpc.bind(client)
    }, undefined, { rpc });
  }, [client]);
  const activeUserId = useRef<string | null>(null);
  const recoveryUserId = useRef<string | null>(null);
  const sessionGeneration = useRef(0);
  const suppressSessionCallbacks = useRef(false);
  const signUpInFlight = useRef(false);

  const authUrl = validatedSupabaseUrl(supabaseUrl);
  const hasPublicConfig = authUrl !== null && supabasePublishableKey.trim().length > 0;

  useEffect(() => {
    if (!accessReady) {
      setIdentity({
        kind: 'error',
        message: 'Tend sign-in is currently unavailable. Try again later.'
      });
      return;
    }
    if (!hasPublicConfig || !authUrl) {
      setIdentity({
        kind: 'error',
        message: 'Tend sign-in is not configured. Try again later.'
      });
      return;
    }
    const factory = clientFactory ?? window.supabase?.createClient;
    if (!factory) {
      setIdentity({
        kind: 'error',
        message: 'The Tend sign-in service could not be loaded. Try again later.'
      });
      return;
    }

    let active = true;
    let startupSettled = false;
    let startupTimeout: number | null = null;
    const settleStartup = () => {
      startupSettled = true;
      if (startupTimeout !== null) window.clearTimeout(startupTimeout);
    };
    if (hasRecoveryLinkError(window.location)) {
      setAuthScreen('recovery-error');
      clearRecoveryFragment();
    }

    let authClient: PreviewAuthClient;
    try {
      authClient = factory(authUrl, supabasePublishableKey.trim(), {
        auth: {
          autoRefreshToken: true,
          detectSessionInUrl: true,
          flowType: 'pkce',
          persistSession: true,
          storage: window.localStorage,
          storageKey: authStorageKey
        }
      });
      setClient(authClient);
      startupTimeout = window.setTimeout(() => {
        if (!active || startupSettled) return;
        settleStartup();
        setIdentity({
          kind: 'error',
          message: 'Tend sign-in is taking longer than expected. Reload this page to try again.'
        });
      }, 15_000);
      const { data: { subscription } } = authClient.auth.onAuthStateChange((event, session) => {
        if (!active) return;
        settleStartup();
        if (session && suppressSessionCallbacks.current) return;
        const userId = session?.user?.id ?? null;
        if (userId !== activeUserId.current) {
          sessionGeneration.current += 1;
          activeUserId.current = userId;
          recoveryUserId.current = null;
        }
        if (event === 'TOKEN_REFRESHED' && session) {
          setAuthRefreshSequence(sequence => sequence + 1);
        }
        if (event === 'PASSWORD_RECOVERY' && session) {
          recoveryUserId.current = userId;
          setIdentity({ kind: 'pending' });
          setAuthMessage('');
          setAuthScreen('recovery');
          clearRecoveryFragment();
          return;
        }
        if (!session) {
          recoveryUserId.current = null;
          setIdentity({ kind: 'signed-out' });
          return;
        }
        setIdentity(createAuthenticatedPreviewIdentity(
          userId ?? '',
          sessionGeneration.current,
          session.user.email,
          previewUserDisplayName(session.user)
        ));
      });
      return () => {
        active = false;
        if (startupTimeout !== null) window.clearTimeout(startupTimeout);
        subscription.unsubscribe();
      };
    } catch {
      if (startupTimeout !== null) window.clearTimeout(startupTimeout);
      setIdentity({
        kind: 'error',
        message: 'Tend sign-in could not be initialized. Reload this page to try again.'
      });
    }
  }, [accessReady, authUrl, clientFactory, hasPublicConfig, supabasePublishableKey]);

  async function signIn(email: string, password: string) {
    if (!client || isSigningOut || isSigningUp || signUpInFlight.current) return;
    suppressSessionCallbacks.current = true;
    setIsSigningIn(true);
    setAuthMessage('');
    try {
      const result = await client.auth.signInWithPassword({ email, password });
      if (result.error) {
        suppressSessionCallbacks.current = false;
        setAuthMessage('Sign-in was not successful. Check the email and password, then try again.');
      } else if (result.data?.session) {
        suppressSessionCallbacks.current = false;
        const userId = result.data.session.user.id;
        if (userId !== activeUserId.current) {
          sessionGeneration.current += 1;
          activeUserId.current = userId;
        }
        setIdentity(createAuthenticatedPreviewIdentity(
          userId,
          sessionGeneration.current,
          result.data.session.user.email,
          previewUserDisplayName(result.data.session.user)
        ));
      } else {
        suppressSessionCallbacks.current = false;
      }
    } catch {
      suppressSessionCallbacks.current = false;
      setAuthMessage('Tend sign-in could not be reached. Check your connection and try again.');
    } finally {
      setIsSigningIn(false);
    }
  }

  async function signUp(email: string, password: string, confirmation: string) {
    if (!client || isSigningIn || isSigningOut || isSigningUp || signUpInFlight.current) return;
    if (password.length < 8) {
      setAuthMessage('Use a password with at least 8 characters.');
      return;
    }
    if (password !== confirmation) {
      setAuthMessage('The passwords do not match. Check both fields and try again.');
      return;
    }
    signUpInFlight.current = true;
    suppressSessionCallbacks.current = true;
    setIsSigningUp(true);
    setAuthMessage('');
    try {
      const result = await client.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: previewAppReturnToUrl() }
      });
      if (result.error) {
        suppressSessionCallbacks.current = false;
        setAuthMessage('We could not create your account. This email may already be in use, or the details may be invalid.');
      } else if (result.data?.session) {
        suppressSessionCallbacks.current = false;
        const userId = result.data.session.user.id;
        if (userId !== activeUserId.current) {
          sessionGeneration.current += 1;
          activeUserId.current = userId;
        }
        setIdentity(createAuthenticatedPreviewIdentity(
          userId,
          sessionGeneration.current,
          result.data.session.user.email,
          previewUserDisplayName(result.data.session.user)
        ));
      } else {
        suppressSessionCallbacks.current = false;
        setAuthScreen('sign-up-success');
      }
    } catch {
      suppressSessionCallbacks.current = false;
      setAuthMessage('Account creation could not be reached. Check your connection and try again.');
    } finally {
      signUpInFlight.current = false;
      setIsSigningUp(false);
    }
  }

  async function requestPasswordReset(email: string) {
    if (!client || isSigningIn || isSigningOut) return;
    setIsRequestingReset(true);
    setAuthMessage('');
    try {
      const result = await client.auth.resetPasswordForEmail(email, {
        redirectTo: previewAppReturnToUrl()
      });
      if (result.error) {
        setAuthMessage('We could not send a reset email right now. Try again shortly.');
        return;
      }
      setAuthMessage('If that email belongs to a Tend account, a password-reset link has been sent.');
    } catch {
      setAuthMessage('We could not send a reset email right now. Check your connection and try again.');
    } finally {
      setIsRequestingReset(false);
    }
  }

  async function updatePassword(password: string, confirmation: string) {
    if (!client || isSavingPassword || isSigningOut) return;
    if (password.length < 8) {
      setAuthMessage('Use a password with at least 8 characters.');
      return;
    }
    if (password !== confirmation) {
      setAuthMessage('The passwords do not match. Check both fields and try again.');
      return;
    }
    if (!activeUserId.current || recoveryUserId.current !== activeUserId.current) {
      setAuthMessage('This reset link is no longer active. Request a new password-reset link.');
      setAuthScreen('recovery-error');
      return;
    }

    setIsSavingPassword(true);
    setAuthMessage('');
    try {
      const result = await client.auth.updateUser({ password });
      if (result.error) {
        setAuthMessage('We could not update your password. The reset link may have expired; request a new one and try again.');
        return;
      }
      recoveryUserId.current = null;
      setIdentity(createAuthenticatedPreviewIdentity(activeUserId.current, sessionGeneration.current));
      setAuthScreen('password-updated');
    } catch {
      setAuthMessage('We could not update your password. Check your connection and try again.');
    } finally {
      setIsSavingPassword(false);
    }
  }

  async function signOut() {
    const currentClient = client;
    suppressSessionCallbacks.current = true;
    sessionGeneration.current += 1;
    activeUserId.current = null;
    recoveryUserId.current = null;
    setIdentity({ kind: 'signed-out' });
    setAuthMessage('');
    setAuthScreen('sign-in');
    if (!currentClient) return;
    setIsSigningOut(true);
    try {
      const result = await currentClient.auth.signOut({ scope: 'local' });
      if (result.error) {
        setIdentity({
          kind: 'error',
          message: 'The local Tend session could not be ended. Reload this page before continuing.'
        });
      }
    } catch {
      setIdentity({
        kind: 'error',
        message: 'The local Tend session could not be ended. Reload this page before continuing.'
      });
    } finally {
      setIsSigningOut(false);
    }
  }

  if (authScreen === 'recovery') {
    return (
      <PreviewAuthLayout
        title="Choose a new password"
        description="Create a new password for your Tend account."
      >
        <form
          className="preview-login__form"
          onSubmit={event => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void updatePassword(
              String(form.get('password') ?? ''),
              String(form.get('confirmPassword') ?? '')
            );
          }}
        >
          <label>
            New password
            <input name="password" type="password" autoComplete="new-password" minLength={8} required />
          </label>
          <label>
            Confirm password
            <input name="confirmPassword" type="password" autoComplete="new-password" minLength={8} required />
          </label>
          <button type="submit" disabled={!client || isSavingPassword || isSigningOut}>
            {isSavingPassword ? 'Saving password…' : 'Save new password'}
          </button>
        </form>
        {authMessage && <p className="preview-login__error" role="alert">{authMessage}</p>}
      </PreviewAuthLayout>
    );
  }
  if (authScreen === 'recovery-error') {
    return (
      <PreviewAuthLayout
        title="This reset link can’t be used"
        description="It may have expired or already been used. Return to sign in and request a new password-reset link."
      >
        <button className="preview-login__text-button" type="button" onClick={() => {
          setAuthMessage('');
          setAuthScreen('sign-in');
        }}>
          Back to sign in
        </button>
      </PreviewAuthLayout>
    );
  }
  if (authScreen === 'password-updated') {
    return (
      <PreviewAuthLayout
        title="Your password is updated"
        description="Your new password is ready. Continue to your separate Preview workspace."
      >
        <button className="preview-login__primary-action" type="button" onClick={() => setAuthScreen('sign-in')}>
          Continue to Preview
        </button>
      </PreviewAuthLayout>
    );
  }
  if (identity.kind === 'pending') {
    return <StartupLoadingScreen />;
  }
  if (identity.kind === 'authenticated') {
    return (
      <App
        identity={identity}
        authRefreshSequence={authRefreshSequence}
        onSignOut={signOut}
        isAccountBackupIdentityCurrent={() => activeUserId.current === identity.accountId
          && sessionGeneration.current === identity.sessionGeneration}
        {...(accountBackupApi ? { accountBackupApi } : {})}
      />
    );
  }
  if (identity.kind === 'error') {
    return <PreviewAccessNotice message={identity.message} />;
  }

  if (authScreen === 'sign-up-success') {
    return (
      <PreviewAuthLayout
        title="Check your email"
        description="Your Tend account is ready to be confirmed. Follow the confirmation email, then sign in."
      >
        <button className="preview-login__primary-action" type="button" onClick={() => {
          setAuthMessage('');
          setAuthScreen('sign-in');
        }}>
          Continue to sign in
        </button>
      </PreviewAuthLayout>
    );
  }

  if (authScreen === 'sign-up') {
    return (
      <PreviewAuthLayout
        title="Create your Tend account"
        description="Use your email and a password with at least 8 characters."
      >
        <form
          className="preview-login__form"
          onSubmit={event => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void signUp(
              String(form.get('email') ?? '').trim(),
              String(form.get('password') ?? ''),
              String(form.get('confirmPassword') ?? '')
            );
          }}
        >
          <label>
            Email address
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <PasswordField
            name="password"
            label="Password"
            autoComplete="new-password"
            minLength={8}
          />
          <PasswordField
            name="confirmPassword"
            label="Confirm password"
            autoComplete="new-password"
            minLength={8}
          />
          <button type="submit" disabled={!client || isSigningUp || isSigningIn || isSigningOut}>
            {isSigningUp ? 'Creating account…' : 'Create account'}
          </button>
        </form>
        {authMessage && <p className="preview-login__error" role="alert">{authMessage}</p>}
        <button className="preview-login__text-button" type="button" disabled={isSigningUp} onClick={() => {
          setAuthMessage('');
          setAuthScreen('sign-in');
        }}>
          Back to sign in
        </button>
      </PreviewAuthLayout>
    );
  }

  if (authScreen === 'request-reset') {
    return (
      <PreviewAuthLayout
        title="Reset your password"
        description="We’ll email a secure reset link if there is an account for that address."
      >
        <form
          className="preview-login__form"
          onSubmit={event => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void requestPasswordReset(String(form.get('email') ?? '').trim());
          }}
        >
          <label>
            Email address
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <button type="submit" disabled={!client || isRequestingReset || isSigningOut}>
            {isRequestingReset ? 'Sending link…' : 'Send reset link'}
          </button>
        </form>
        {authMessage && <p className="preview-login__status" role="status">{authMessage}</p>}
        <button className="preview-login__text-button" type="button" onClick={() => {
          setAuthMessage('');
          setAuthScreen('sign-in');
        }}>
          Back to sign in
        </button>
      </PreviewAuthLayout>
    );
  }

  const isPagesMode = import.meta.env.MODE === 'pages';

  return (
    <PreviewAuthLayout
      title="Sign in with Tend"
      brandLabel={isPagesMode ? 'Tend' : 'Tend Preview'}
      description={isPagesMode
        ? 'Sign in with your Tend email and password to continue.'
        : 'Use your existing Tend email and password. Preview keeps a separate local copy on this device.'}
    >
        <form
          className="preview-login__form"
          onSubmit={event => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void signIn(String(form.get('email') ?? '').trim(), String(form.get('password') ?? ''));
          }}
        >
          <label>
            Email address
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <PasswordField
            name="password"
            label="Password"
            autoComplete="current-password"
          />
          <button type="submit" disabled={!client || isSigningIn || isSigningOut}>
            {isSigningIn ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        {authMessage && <p className="preview-login__error" role="alert">{authMessage}</p>}
        <div className="preview-login__secondary-actions">
          <button className="preview-login__text-button" type="button" onClick={() => {
            setAuthMessage('');
            setAuthScreen('sign-up');
          }}>
            Sign up
          </button>
          <button className="preview-login__text-button" type="button" onClick={() => {
            setAuthMessage('');
            setAuthScreen('request-reset');
          }}>
            Forgot password?
          </button>
        </div>
    </PreviewAuthLayout>
  );
}

type PreviewAuthScreen =
  | 'sign-in'
  | 'sign-up'
  | 'sign-up-success'
  | 'request-reset'
  | 'recovery'
  | 'recovery-error'
  | 'password-updated';

function PasswordField({
  name,
  label,
  autoComplete,
  minLength
}: {
  name: string;
  label: string;
  autoComplete: 'current-password' | 'new-password';
  minLength?: number;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <label className="preview-login__password-field">
      {label}
      <span className="preview-login__password-control">
        <input
          name={name}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          {...(minLength ? { minLength } : {})}
          required
        />
        <button
          className="preview-login__password-toggle"
          type="button"
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          aria-pressed={visible}
          onClick={() => setVisible(current => !current)}
        >
          {visible ? 'Hide' : 'Show'}
        </button>
      </span>
    </label>
  );
}

function PreviewAuthLayout({
  title,
  description,
  brandLabel = 'Tend Preview',
  children
}: {
  title: string;
  description: string;
  brandLabel?: string;
  children: ReactNode;
}) {
  return (
    <main className="preview-login" aria-labelledby="preview-login-title">
      <section className="preview-login__card">
        <p className="preview-login__eyebrow">{brandLabel}</p>
        <h1 id="preview-login-title">{title}</h1>
        <p>{description}</p>
        {children}
        <PreviewBuildLabel className="preview-login__build" />
      </section>
    </main>
  );
}

function PreviewAccessNotice({ message }: { message: string }) {
  return (
    <StartupErrorScreen title="Tend sign-in is unavailable" message={message} classicUrl={classicUrl} />
  );
}

function hasRecoveryLinkError(location: Location): boolean {
  const search = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  const error = search.get('error') ?? hash.get('error');
  const errorCode = search.get('error_code') ?? hash.get('error_code');
  const type = search.get('type') ?? hash.get('type');
  return Boolean(error || errorCode) && (type === 'recovery' || errorCode === 'otp_expired' || errorCode === 'access_denied');
}

function clearRecoveryFragment() {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  if (hash.has('type') || hash.has('error') || hash.has('error_code')) {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  }
}

function validatedSupabaseUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.endsWith('.supabase.co')
      ? url.toString().replace(/\/$/, '')
      : null;
  } catch {
    return null;
  }
}

function previewAppReturnToUrl(): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  return url.toString();
}
