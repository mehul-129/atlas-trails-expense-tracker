import { useState } from 'react';
import { Eye, Lock, LogOut, ShieldAlert, ShieldCheck } from 'lucide-react';
import { FIXED_ACCOUNT_HOLDERS } from '../lib/seedData.ts';
import { AtlasLogo } from './AtlasLogo.tsx';

interface LoginWallProps {
  signedInEmail?: string | null;
  accessReason?: string | null;
  authError?: string | null;
  loading?: boolean;
  onGoogleSignIn: () => Promise<void>;
  onGuestSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function LoginWall({
  signedInEmail,
  accessReason,
  authError,
  loading,
  onGoogleSignIn,
  onGuestSignIn,
  onSignOut,
}: LoginWallProps) {
  const [signingInMode, setSigningInMode] = useState<'google' | 'guest' | null>(null);
  const [previewMemberId, setPreviewMemberId] = useState<string>(FIXED_ACCOUNT_HOLDERS[0].id);

  async function handleGoogleClick() {
    setSigningInMode('google');
    try {
      await onGoogleSignIn();
    } finally {
      setSigningInMode(null);
    }
  }

  async function handleGuestClick() {
    setSigningInMode('guest');
    try {
      await onGuestSignIn();
    } finally {
      setSigningInMode(null);
    }
  }

  const isRestrictedUser = Boolean(signedInEmail && accessReason);
  const previewMember =
    FIXED_ACCOUNT_HOLDERS.find((m) => m.id === previewMemberId) ?? FIXED_ACCOUNT_HOLDERS[0];
  const busy = Boolean(signingInMode || loading);

  return (
    <div className="min-h-screen bg-[#F5ECE0] text-[#2C1A15] flex flex-col items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-[460px] space-y-6">
        {/* Centered Boutique Card */}
        <div className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas p-6 sm:p-9 space-y-6">
          <div className="text-center space-y-2 pb-5 border-b border-[#E4D5C3]/80">
            <div className="flex justify-center">
              <AtlasLogo size="lg" />
            </div>
            <p className="text-xs font-medium tracking-wide uppercase text-[#8E352E]">
              Company Ledger &amp; Expense Control
            </p>
          </div>

          {isRestrictedUser ? (
            <div className="space-y-5">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FEF5E7] border border-[#F3DCB8] text-[#B4690E] text-xs font-semibold">
                  <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Workspace Authorization Required</span>
                </div>
                <h1 className="font-serif text-2xl font-semibold text-[#2C1A15] [text-wrap:balance]">
                  Verify your team access
                </h1>
                <p className="text-sm text-[#6E5649] leading-relaxed">
                  Signed in as <strong className="font-semibold text-[#2C1A15]">{signedInEmail}</strong>, which is not yet authorized in the Atlas Trails workspace.
                </p>
              </div>

              {accessReason && (
                <div className="p-3.5 rounded-xl bg-[#FEF5E7] border border-[#F3DCB8] text-xs text-[#8E352E] leading-relaxed">
                  {accessReason}
                </div>
              )}

              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleGoogleClick()}
                  disabled={busy}
                  className="w-full h-11 px-4 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] disabled:opacity-60 text-[#FFFDF9] text-sm font-semibold transition-colors cursor-pointer"
                >
                  Switch Google Account
                </button>
                <button
                  type="button"
                  onClick={() => void handleGuestClick()}
                  disabled={busy}
                  className="w-full h-11 px-4 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] hover:bg-[#F5ECE0] disabled:opacity-60 text-[#8E352E] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Eye className="w-4 h-4" aria-hidden="true" />
                  <span>{signingInMode === 'guest' ? 'Entering Guest View...' : 'Continue as Guest (View-Only)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="w-full h-10 px-4 rounded-xl border border-[#E4D5C3] bg-[#F5ECE0]/50 hover:bg-[#F5ECE0] text-[#2C1A15] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="space-y-1.5 text-center">
                <h1 className="font-serif text-2xl font-semibold text-[#2C1A15] [text-wrap:balance]">
                  Welcome back to your ledger
                </h1>
                <p className="text-xs sm:text-sm text-[#6E5649] leading-relaxed">
                  Manage Lena-Dena settlements, trip expenses, GST bills, and monthly payroll across the company team.
                </p>
              </div>

              {/* Member Selector Pills */}
              <div className="space-y-2.5">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E5649] text-center">
                  Company Account Holders
                </span>
                <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Company member accounts">
                  {FIXED_ACCOUNT_HOLDERS.map((member) => {
                    const active = member.id === previewMemberId;
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => setPreviewMemberId(member.id)}
                        className={`h-10 rounded-xl text-xs font-semibold transition-colors cursor-pointer border flex items-center justify-center gap-1.5 ${
                          active
                            ? 'bg-[#8E352E] text-[#FFFDF9] border-[#8E352E]'
                            : 'bg-[#F5ECE0]/70 text-[#2C1A15] border-[#E4D5C3] hover:bg-[#F5ECE0]'
                        }`}
                      >
                        <span>{member.name}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="px-3.5 py-2.5 rounded-xl bg-[#F5ECE0]/60 border border-[#E4D5C3] flex items-center justify-between text-xs">
                  <div className="min-w-0">
                    <span className="font-semibold text-[#2C1A15] block truncate">
                      {previewMember.name}
                    </span>
                    <span className="text-[11px] text-[#6E5649] block truncate">
                      {previewMember.role === 'admin' ? 'Company Admin' : 'Company Member'}
                    </span>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                      previewMember.role === 'admin'
                        ? 'bg-[#EAF4EC] text-[#2E6F40] border border-[#C8E2CE]'
                        : 'bg-[#FFFDF9] text-[#6E5649] border border-[#E4D5C3]'
                    }`}
                  >
                    {previewMember.role === 'admin' ? 'Admin' : 'Member'}
                  </span>
                </div>
              </div>

              {authError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-[#FBEAEA] border border-[#F0C8C8] text-xs font-medium text-[#9E2A2B]"
                >
                  {authError}
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => void handleGoogleClick()}
                  disabled={busy}
                  className="w-full h-12 px-4 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] disabled:opacity-60 text-[#FFFDF9] text-sm font-semibold transition-colors flex items-center justify-center gap-2.5 cursor-pointer shadow-xs"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                    />
                  </svg>
                  <span>
                    {signingInMode === 'google' || loading
                      ? 'Verifying Workspace...'
                      : 'Continue with Google'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleGuestClick()}
                  disabled={busy}
                  className="w-full h-11 px-4 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] hover:bg-[#F5ECE0] disabled:opacity-60 text-[#8E352E] text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {signingInMode === 'guest'
                      ? 'Opening Guest Preview...'
                      : 'Continue as Guest (View-Only)'}
                  </span>
                </button>
              </div>

              <div className="pt-3 border-t border-[#E4D5C3]/70 flex items-center justify-center gap-2 text-[11px] text-[#6E5649]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#2E6F40] shrink-0" aria-hidden="true" />
                <span>Admin edits require Google verification · Guests have read-only access</span>
              </div>
            </div>
          )}
        </div>

        <p className="text-[11px] text-[#6E5649] text-center flex items-center justify-center gap-1.5">
          <Lock className="w-3 h-3 text-[#8E352E]" aria-hidden="true" />
          <span>Synced with Firebase Authentication &amp; Cloud Firestore</span>
        </p>
      </div>
    </div>
  );
}
