import { useState, type FormEvent } from 'react';
import { sendEmailVerification } from 'firebase/auth';
import { Download, KeyRound, LogOut, ShieldCheck, Sparkles } from 'lucide-react';
import { auth, getOrCreateDeviceId } from '../../lib/firebase';
import {
  exportWorkspaceBundleApi,
  revokeDeviceSession,
  setApprovalPin,
} from '../../utils/apiClient';
import { formatIsoLocalTimestamp } from '../../utils/dates';
import { AnimatedWords } from '../AnimatedWords';
import type {
  DeviceSessionRecord,
  FamilyWorkspace,
  HouseRules,
} from '../../types/familyos';

interface SettingsViewProps {
  workspace: FamilyWorkspace;
  authUser: { email: string; displayName: string; emailVerified: boolean; hasApprovalPin: boolean } | null;
  sessions: DeviceSessionRecord[];
  onRefreshMe: () => Promise<void>;
  onUpdateRules: (patch: Partial<HouseRules>) => Promise<void>;
  onToggleCircleAi: (circleId: string, aiEnabled: boolean) => Promise<void>;
  onRemoteRevokedCurrent: () => void;
}

export function SettingsView({
  workspace,
  authUser,
  sessions,
  onRefreshMe,
  onUpdateRules,
  onToggleCircleAi,
  onRemoteRevokedCurrent,
}: SettingsViewProps) {
  const [pin, setPin] = useState('');
  const [pinStatus, setPinStatus] = useState('');
  const [verifyMsg, setVerifyMsg] = useState('');
  const [exporting, setExporting] = useState(false);

  const currentDeviceId = getOrCreateDeviceId();
  const canManageWorkspace =
    !workspace.isDemo &&
    (workspace.isPrincipal ||
      workspace.scopes?.Settings === 'edit' ||
      workspace.scopes?.Settings === 'approve');

  const handleSavePin = async (e: FormEvent) => {
    e.preventDefault();
    setPinStatus('');
    try {
      await setApprovalPin(pin.trim());
      setPin('');
      setPinStatus('Approval PIN updated.');
      await onRefreshMe();
    } catch (err) {
      setPinStatus(err instanceof Error ? err.message : 'Unable to save PIN.');
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    await revokeDeviceSession(sessionId);
    await onRefreshMe();
    if (sessionId === currentDeviceId) {
      onRemoteRevokedCurrent();
    }
  };

  const handleSendVerify = async () => {
    if (!auth.currentUser) return;
    setVerifyMsg('');
    try {
      await sendEmailVerification(auth.currentUser);
      setVerifyMsg('Verification email sent.');
    } catch (err) {
      setVerifyMsg(err instanceof Error ? err.message : 'Failed to send verification email.');
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const bundle = await exportWorkspaceBundleApi(workspace.id);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `familyos-${workspace.id}-archive.json`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <AnimatedWords
          text="Security & Settings"
          as="h1"
          className="font-serif-display text-3xl sm:text-4xl mb-1.5"
        />
        <p className="text-sm sm:text-base" style={{ color: 'var(--mute)' }}>
          Manage trusted devices, approval PIN re-checks, AI circle switches, and full workspace exports.
        </p>
      </div>

      {/* Account & Approval PIN */}
      <section className="glass-panel rounded-3xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--edge)' }}>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="font-serif-display text-2xl">Account &amp; approval re-check</h2>
          </div>
          {authUser && (
            <span className="text-xs font-mono-tabular" style={{ color: authUser.emailVerified ? 'var(--ok)' : 'var(--accent)' }}>
              {authUser.emailVerified ? 'Email verified' : 'Email unverified'}
            </span>
          )}
        </div>

        {authUser && !authUser.emailVerified && (
          <div className="glass-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs" style={{ color: 'var(--mute)' }}>
              Verify {authUser.email} to confirm your identity across devices.
            </p>
            <button
              type="button"
              onClick={handleSendVerify}
              className="glass-btn px-4 py-1.5 rounded-full text-xs cursor-pointer"
            >
              Send verification email
            </button>
          </div>
        )}
        {verifyMsg && <p className="text-xs" style={{ color: 'var(--ok)' }}>{verifyMsg}</p>}

        <form onSubmit={handleSavePin} className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            <KeyRound className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <span>
              Approval PIN ({authUser?.hasApprovalPin ? 'Configured — required before approving' : 'Optional — recommended on trusted devices'})
            </span>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <input
              type="password"
              inputMode="numeric"
              pattern="\d{4,8}"
              minLength={4}
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="Enter 4–8 digit PIN"
              className="glass-input rounded-xl px-3.5 py-2 text-sm w-52 font-mono-tabular"
            />
            <button type="submit" className="glass-btn-primary px-5 py-2 rounded-full text-xs cursor-pointer">
              {authUser?.hasApprovalPin ? 'Update PIN' : 'Enable approval PIN'}
            </button>
          </div>
          {pinStatus && <p className="text-xs" style={{ color: 'var(--accent)' }}>{pinStatus}</p>}
        </form>
      </section>

      {/* Trusted Device Sessions */}
      <section className="glass-panel rounded-3xl p-6 space-y-4">
        <div className="pb-3 border-b" style={{ borderColor: 'var(--edge)' }}>
          <h2 className="font-serif-display text-2xl">Trusted devices &amp; sessions</h2>
          <p className="text-xs mt-1" style={{ color: 'var(--mute)' }}>
            30-day device sessions associated with your account. Revoke any lost or shared device remotely.
          </p>
        </div>

        {sessions.length === 0 ? (
          <p className="text-xs" style={{ color: 'var(--mute)' }}>
            No trusted-device tokens registered yet. Enable &quot;Keep me signed in on this device&quot; on sign-in.
          </p>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
            {sessions.map((s) => {
              const isCurrent = s.id === currentDeviceId;
              const isRevoked = !!s.revokedAt;
              return (
                <div key={s.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">
                      {s.deviceLabel}{' '}
                      {isCurrent && (
                        <span className="text-xs font-normal" style={{ color: 'var(--ok)' }}>
                          · This device
                        </span>
                      )}
                    </p>
                    <p className="text-xs font-mono-tabular" style={{ color: 'var(--mute)' }}>
                      Last seen {formatIsoLocalTimestamp(s.lastSeenAt)} · Trusted until{' '}
                      {new Date(s.trustedUntil).toLocaleDateString()}
                    </p>
                  </div>

                  {isRevoked ? (
                    <span className="text-xs" style={{ color: 'var(--bad)' }}>
                      Signed out
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleRevokeSession(s.id)}
                      className="glass-btn px-3.5 py-1.5 rounded-full text-xs inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Remote sign out</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* AI Switches */}
      {canManageWorkspace && (
        <section className="glass-panel rounded-3xl p-6 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b" style={{ borderColor: 'var(--edge)' }}>
            <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="font-serif-display text-2xl">Ask AI switches</h2>
          </div>

          <label className="flex items-center justify-between gap-4 py-2 cursor-pointer">
            <div>
              <p className="text-sm font-medium">Workspace global Ask AI switch</p>
              <p className="text-xs" style={{ color: 'var(--mute)' }}>
                Turning this off immediately blocks server-side Gemini queries for the entire family office.
              </p>
            </div>
            <input
              type="checkbox"
              checked={workspace.rules.aiEnabled !== false}
              onChange={(e) => onUpdateRules({ aiEnabled: e.target.checked })}
              className="w-4 h-4 accent-[var(--accent)]"
            />
          </label>

          {workspace.circles && workspace.circles.length > 0 && (
            <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--edge)' }}>
              <p className="text-xs uppercase tracking-wider" style={{ color: 'var(--mute)' }}>
                Per-circle Ask AI permissions
              </p>
              <div className="divide-y" style={{ borderColor: 'var(--edge)' }}>
                {workspace.circles.map((cir) => (
                  <label key={cir.id} className="flex items-center justify-between gap-4 py-2.5 cursor-pointer text-sm">
                    <span>{cir.name} circle</span>
                    <input
                      type="checkbox"
                      checked={cir.aiEnabled}
                      onChange={(e) => onToggleCircleAi(cir.id, e.target.checked)}
                      className="w-4 h-4 accent-[var(--accent)]"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Full Export */}
      {canManageWorkspace && (
        <section className="glass-panel rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-serif-display text-2xl mb-1">Full workspace archive export</h2>
            <p className="text-xs" style={{ color: 'var(--mute)' }}>
              Download complete JSON records plus stored Document Vault payloads (sealed documents remain encrypted). Logged on the audit chain.
            </p>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={handleExport}
            className="glass-btn-primary px-5 py-2.5 rounded-full text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting ? 'Preparing archive...' : 'Export JSON + files'}</span>
          </button>
        </section>
      )}
    </div>
  );
}
