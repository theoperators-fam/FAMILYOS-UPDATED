import { useEffect, useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { ArrowLeft, CheckCircle2, MailCheck } from 'lucide-react';
import { auth, applyAuthPersistence } from '../lib/firebase';
import { acceptInvitation, previewInvitation } from '../utils/apiClient';
import { GuillocheSeal } from './GuillocheSeal';
import { AnimatedWords } from './AnimatedWords';

interface SignInModalProps {
  inviteToken?: string | null;
  authUser: { email: string; displayName: string; emailVerified: boolean } | null;
  onBackHome: () => void;
  onAuthenticated: (opts: { keepSignedIn: boolean; acceptedFamilyId?: string }) => Promise<void>;
}

interface InvitationPreview {
  id: string;
  familyId: string;
  familyName: string;
  email: string;
  displayName: string;
  roleLabel: string;
  expiresAt: string;
  acceptedAt: string | null;
  expired: boolean;
}

export function SignInModal({
  inviteToken,
  authUser,
  onBackHome,
  onAuthenticated,
}: SignInModalProps) {
  const [mode, setMode] = useState<'signin' | 'register'>(inviteToken ? 'register' : 'signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [keepSignedIn, setKeepSignedIn] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [verificationSent, setVerificationSent] = useState(false);
  const [inviteInfo, setInviteInfo] = useState<InvitationPreview | null>(null);
  const [inviteLoadError, setInviteLoadError] = useState('');

  useEffect(() => {
    if (!inviteToken) {
      setInviteInfo(null);
      setInviteLoadError('');
      return;
    }
    previewInvitation(inviteToken)
      .then((res) => {
        setInviteInfo(res.invitation);
        setEmail(res.invitation.email);
        setDisplayName(res.invitation.displayName);
        setInviteLoadError('');
      })
      .catch((err) => {
        setInviteLoadError(err instanceof Error ? err.message : 'Unable to load invitation.');
      });
  }, [inviteToken]);

  const finishAuthFlow = async () => {
    let acceptedFamilyId: string | undefined;
    if (inviteToken) {
      const res = await acceptInvitation(inviteToken);
      acceptedFamilyId = res.familyId;
    }
    await onAuthenticated({ keepSignedIn, acceptedFamilyId });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setLoading(true);
    try {
      await applyAuthPersistence(keepSignedIn);
      if (mode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (displayName.trim()) {
          await updateProfile(cred.user, { displayName: displayName.trim() });
        }
        try {
          await sendEmailVerification(cred.user);
          setVerificationSent(true);
        } catch {
          // Email verification dispatch failed transiently; account is created
        }
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
      await finishAuthFlow();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.includes('auth/operation-not-allowed')) {
        setError('Email/password sign-in is disabled in Firebase Console. Sign in with Google below or enable Email/Password under Authentication.');
      } else {
        setError(msg.replace(/^Firebase:\s*/i, ''));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setLoading(true);
    try {
      await applyAuthPersistence(keepSignedIn);
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
      await finishAuthFlow();
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Firebase:\s*/i, '') : 'Google sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAcceptExistingUser = async () => {
    if (!inviteToken) return;
    setError('');
    setLoading(true);
    try {
      await finishAuthFlow();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not accept invitation.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-4xl grid md:grid-cols-12 gap-10 lg:gap-14 items-center">
        {/* Editorial Left Column */}
        <aside className="md:col-span-5 text-center md:text-left">
          <div className="inline-block md:block mb-3">
            <GuillocheSeal className="w-20 h-20 mx-auto md:mx-0" animate={false} />
          </div>
          <p className="text-xs uppercase tracking-widest mb-2" style={{ color: 'var(--accent)' }}>
            {inviteInfo ? inviteInfo.familyName : 'FAMILYOS Authentication'}
          </p>
          <AnimatedWords
            as="h2"
            className="font-serif-display text-3xl mb-6"
            segments={[
              { text: 'The operating system for' },
              { text: 'family offices.', italic: true },
            ]}
          />
          <ul className="hidden md:block space-y-0 text-sm">
            <li className="py-3 border-t" style={{ borderColor: 'var(--edge)' }}>
              <strong className="block font-medium mb-0.5" style={{ color: 'var(--ink)' }}>
                Private by design
              </strong>
              <span style={{ color: 'var(--mute)' }}>
                Circle scopes and Postgres row-level security isolate every seat.
              </span>
            </li>
            <li className="py-3 border-t" style={{ borderColor: 'var(--edge)' }}>
              <strong className="block font-medium mb-0.5" style={{ color: 'var(--ink)' }}>
                Every decision on the record
              </strong>
              <span style={{ color: 'var(--mute)' }}>
                Who asked, who approved, and when on a hash-chained ledger.
              </span>
            </li>
            <li className="py-3 border-t border-b" style={{ borderColor: 'var(--edge)' }}>
              <strong className="block font-medium mb-0.5" style={{ color: 'var(--ink)' }}>
                Trusted device sessions
              </strong>
              <span style={{ color: 'var(--mute)' }}>
                Review or revoke active devices anytime in Settings &gt; Security.
              </span>
            </li>
          </ul>
        </aside>

        {/* Frosted Sign-In Card */}
        <div className="md:col-span-7 flex justify-center">
          <div className="glass-panel rounded-3xl p-7 sm:p-8 w-full max-w-md space-y-4">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 text-sm cursor-pointer hover:opacity-100 opacity-80 transition-opacity"
              style={{ color: 'var(--mute)' }}
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to home</span>
            </button>

            <div>
              <AnimatedWords
                text={inviteToken ? 'Accept invitation' : mode === 'signin' ? 'Sign in' : 'Create account'}
                as="h1"
                className="font-serif-display text-3xl mb-1"
              />
              <p className="text-sm" style={{ color: 'var(--mute)' }}>
                {inviteInfo
                  ? `Invited to ${inviteInfo.familyName} as ${inviteInfo.roleLabel}.`
                  : 'Sign in with your verified email or Google account.'}
              </p>
            </div>

            {inviteLoadError && (
              <p className="text-xs glass-surface rounded-xl p-3" style={{ color: 'var(--bad)' }}>
                {inviteLoadError}
              </p>
            )}

            {inviteInfo && (
              <div className="glass-surface rounded-2xl p-3.5 text-xs space-y-1">
                <p className="font-medium" style={{ color: 'var(--ink)' }}>
                  Seat details: {inviteInfo.displayName} ({inviteInfo.email})
                </p>
                <p style={{ color: 'var(--mute)' }}>
                  Role label: {inviteInfo.roleLabel} ·{' '}
                  {inviteInfo.expired
                    ? 'Link expired'
                    : inviteInfo.acceptedAt
                    ? 'Already accepted'
                    : `Expires ${new Date(inviteInfo.expiresAt).toLocaleString()}`}
                </p>
              </div>
            )}

            {authUser && inviteInfo && !inviteInfo.expired && !inviteInfo.acceptedAt ? (
              <div className="space-y-3">
                <div className="glass-surface rounded-2xl p-3.5 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--ok)' }} />
                  <span>Signed in as {authUser.email}</span>
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleAcceptExistingUser}
                  className="glass-btn-primary w-full py-2.5 rounded-full text-sm cursor-pointer disabled:opacity-50"
                >
                  {loading ? 'Activating seat...' : `Accept invitation & enter ${inviteInfo.familyName}`}
                </button>
              </div>
            ) : (
              <>
                <div className="flex gap-1.5 p-1 glass-surface rounded-full">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signin');
                      setError('');
                    }}
                    className={`flex-1 py-1.5 rounded-full text-xs cursor-pointer ${
                      mode === 'signin' ? 'glass-btn-primary' : ''
                    }`}
                  >
                    Sign in
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError('');
                    }}
                    className={`flex-1 py-1.5 rounded-full text-xs cursor-pointer ${
                      mode === 'register' ? 'glass-btn-primary' : ''
                    }`}
                  >
                    Create account
                  </button>
                </div>

                <form onSubmit={handleSubmit} className="space-y-3.5">
                  {mode === 'register' && (
                    <div>
                      <label htmlFor="signin-name" className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                        Full name
                      </label>
                      <input
                        id="signin-name"
                        type="text"
                        required
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                      />
                    </div>
                  )}

                  <div>
                    <label htmlFor="signin-email" className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                      Email
                    </label>
                    <input
                      id="signin-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="username"
                      className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  <div>
                    <label htmlFor="signin-pw" className="block text-xs mb-1" style={{ color: 'var(--mute)' }}>
                      Password (8+ characters)
                    </label>
                    <input
                      id="signin-pw"
                      type="password"
                      minLength={8}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                      className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  <label className="flex items-center gap-2.5 text-sm cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={keepSignedIn}
                      onChange={(e) => setKeepSignedIn(e.target.checked)}
                      className="w-4 h-4 rounded accent-[var(--accent)]"
                    />
                    <span>Keep me signed in on this device (30 days)</span>
                  </label>

                  <button
                    type="submit"
                    disabled={loading}
                    className="glass-btn-primary w-full py-2.5 rounded-full text-sm cursor-pointer disabled:opacity-50"
                  >
                    {loading
                      ? 'Working...'
                      : mode === 'signin'
                      ? 'Sign in'
                      : 'Create account & continue'}
                  </button>
                </form>

                <button
                  type="button"
                  disabled={loading}
                  onClick={handleGoogleSignIn}
                  className="glass-btn w-full py-2.5 rounded-full text-sm cursor-pointer disabled:opacity-50"
                >
                  Continue with Google
                </button>
              </>
            )}

            {verificationSent && (
              <div className="glass-surface rounded-xl p-3 text-xs flex items-start gap-2" style={{ color: 'var(--ok)' }}>
                <MailCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Verification email sent. Please check your inbox.</span>
              </div>
            )}

            {error && (
              <p className="text-xs" role="alert" style={{ color: 'var(--bad)' }}>
                {error}
              </p>
            )}

            <p
              className="text-center text-[11px] tracking-widest pt-2"
              style={{ color: 'var(--mute)' }}
            >
              CONFIDENTIAL · AUTHORISED USERS ONLY
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
