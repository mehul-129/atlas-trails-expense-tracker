import React, { useState } from 'react';
import { Compass, Eye, EyeOff, KeyRound, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import type { AccountHolder } from '../lib/types.ts';

interface LoginWallProps {
  initialized: boolean;
  accounts: AccountHolder[];
  onAuthenticated: (token: string, user: AccountHolder) => void;
}

export function LoginWall({ initialized, accounts, onAuthenticated }: LoginWallProps) {
  const [identifier, setIdentifier] = useState(accounts[0]?.username ?? 'nitin');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);

  const [adminPin, setAdminPin] = useState('');
  const [memberPin, setMemberPin] = useState('');
  const [showSetupPins, setShowSetupPins] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedAccount = accounts.find(
    (a) =>
      a.username.toLowerCase() === identifier.trim().toLowerCase() ||
      a.email.toLowerCase() === identifier.trim().toLowerCase() ||
      a.name.toLowerCase() === identifier.trim().toLowerCase(),
  );

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!identifier.trim()) {
      setError('Select an account or enter your username/email.');
      return;
    }
    if (!/^\d{4}$/.test(pin.trim())) {
      setError('Enter your 4-digit numeric PIN.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: identifier.trim(), pin: pin.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Authentication failed. Check your username and 4-digit PIN.');
        return;
      }
      onAuthenticated(data.token, data.user);
    } catch {
      setError('Unable to reach the Atlas Trails server. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleBootstrapSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!/^\d{4}$/.test(adminPin.trim())) {
      setError('Admin 4-digit PIN for Nitin must be exactly 4 digits.');
      return;
    }
    if (!/^\d{4}$/.test(memberPin.trim())) {
      setError('Initial 4-digit PIN for Rahul, Ritika, and Amit must be exactly 4 digits.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/auth/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminPin: adminPin.trim(),
          memberPin: memberPin.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Could not activate workspace access.');
        return;
      }
      onAuthenticated(data.token, data.user);
    } catch {
      setError('Unable to reach the Atlas Trails server. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 grid lg:grid-cols-12">
      <aside className="lg:col-span-5 bg-slate-900 border-b lg:border-b-0 lg:border-r border-slate-800 p-8 sm:p-10 lg:p-12 flex flex-col justify-between gap-10">
        <div className="space-y-8">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-600 flex items-center justify-center text-white shrink-0">
              <Compass className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <span className="font-display text-xl font-bold tracking-tight text-white block">
                Atlas Trails
              </span>
              <span className="text-xs text-slate-400">
                Financial Accounting &amp; Expense Portal
              </span>
            </div>
          </div>

          <div className="space-y-3 max-w-md">
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
              Company ledger &amp; cash control
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              Manage receivables and payables across Nitin, Rahul, Ritika, and Amit, track locked monthly payroll, and audit UPI, NetBanking, and Cash expenses.
            </p>
          </div>

          <div className="border-t border-slate-800 pt-6 space-y-3">
            <div className="flex items-center justify-between text-xs font-medium text-slate-400">
              <span>Authorized Company Accounts</span>
              <span className="font-mono tabular-nums">{accounts.length} Fixed Accounts</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  className="flex items-center justify-between py-2.5 px-3.5 rounded-lg bg-slate-950/60 border border-slate-800/80 text-sm"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-100 truncate">{acc.name}</div>
                    <div className="text-xs text-slate-400 truncate">
                      {acc.designation} · {acc.email}
                    </div>
                  </div>
                  <span className="text-xs font-medium text-slate-300 shrink-0 ml-3">
                    {acc.role === 'admin' ? 'Admin' : 'Account Holder'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 text-xs text-slate-400 border-t border-slate-800 pt-5">
          <Lock className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
          <span>Authorized accounts only · Public sign-ups disabled</span>
        </div>
      </aside>

      <main className="lg:col-span-7 bg-slate-50 text-slate-900 flex items-center justify-center p-6 sm:p-10 lg:p-14">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-sm">
          {!initialized ? (
            <form onSubmit={handleBootstrapSubmit} className="space-y-6" noValidate>
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-emerald-700 text-xs font-semibold">
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>First-Run Vault Activation</span>
                </div>
                <h2 className="font-display text-2xl font-bold text-slate-900">
                  Set Account Access PINs
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Configure the 4-digit Admin PIN for <strong className="font-semibold text-slate-900">Nitin</strong> and an initial 4-digit PIN for <strong className="font-semibold text-slate-900">Rahul, Ritika, and Amit</strong>.
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
                >
                  {error}
                </div>
              )}

              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="setup-admin-pin"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    Admin 4-Digit PIN (Nitin)
                  </label>
                  <input
                    id="setup-admin-pin"
                    type={showSetupPins ? 'text' : 'password'}
                    inputMode="numeric"
                    maxLength={4}
                    autoComplete="new-password"
                    value={adminPin}
                    onChange={(e) => setAdminPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="e.g. 2408"
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white font-mono text-base tracking-[0.35em] placeholder:tracking-normal placeholder:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="setup-member-pin"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    Initial 4-Digit PIN (Rahul, Ritika, Amit)
                  </label>
                  <input
                    id="setup-member-pin"
                    type={showSetupPins ? 'text' : 'password'}
                    inputMode="numeric"
                    maxLength={4}
                    autoComplete="new-password"
                    value={memberPin}
                    onChange={(e) => setMemberPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="e.g. 1122"
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white font-mono text-base tracking-[0.35em] placeholder:tracking-normal placeholder:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                    required
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showSetupPins}
                    onChange={(e) => setShowSetupPins(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span>Show PIN digits while setting up</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-11 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" aria-hidden="true" />
                <span>{isSubmitting ? 'Activating Vault...' : 'Activate & Enter Dashboard'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-6" noValidate>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-emerald-700 text-xs font-semibold">
                  <UserCheck className="w-4 h-4" aria-hidden="true" />
                  <span>Authorized Member Sign-In</span>
                </div>
                <h2 className="font-display text-2xl font-bold text-slate-900">
                  Sign in to Atlas Trails
                </h2>
                <p className="text-sm text-slate-600">
                  Select your account or enter your email and 4-digit PIN.
                </p>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-medium text-slate-500">
                  Quick Select Account
                </span>
                <div className="grid grid-cols-4 gap-2">
                  {accounts.map((acc) => {
                    const isActive = selectedAccount?.id === acc.id;
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => {
                          setIdentifier(acc.username);
                          setError(null);
                        }}
                        className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer border ${
                          isActive
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {acc.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
                >
                  {error}
                </div>
              )}

              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="login-identifier"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    Username or Email
                  </label>
                  <input
                    id="login-identifier"
                    type="text"
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="e.g. nitin or rahul@atlastrails.in"
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                    required
                  />
                  {selectedAccount && (
                    <p className="mt-1.5 text-xs text-slate-500">
                      {selectedAccount.name} · {selectedAccount.designation}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="login-pin"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    4-Digit PIN
                  </label>
                  <div className="relative">
                    <input
                      id="login-pin"
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      maxLength={4}
                      autoComplete="current-password"
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      className="w-full h-11 pl-3.5 pr-11 rounded-lg border border-slate-300 bg-white font-mono text-base tracking-[0.35em] placeholder:tracking-normal text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin((prev) => !prev)}
                      aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-11 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <Lock className="w-4 h-4" aria-hidden="true" />
                <span>{isSubmitting ? 'Verifying PIN...' : 'Sign In to Atlas Trails'}</span>
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
