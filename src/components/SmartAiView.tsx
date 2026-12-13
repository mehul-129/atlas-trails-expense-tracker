import React, { useState } from 'react';
import { CheckCircle2, Play, Sparkles, AlertTriangle, RotateCcw } from 'lucide-react';
import type { AiAction, AppliedAiActionResult, AtlasStoreSnapshot } from '../lib/aiActions.ts';
import type { AccountHolder } from '../lib/types.ts';

interface SmartAiViewProps {
  currentUser: AccountHolder;
  token: string;
  onStoreUpdated: (nextStore: AtlasStoreSnapshot) => void;
  onNavigateExcel: () => void;
}

interface AiExecutionRecord {
  id: string;
  prompt: string;
  summary: string;
  explanation: string;
  applied: AppliedAiActionResult[];
  warnings: string[];
  timestamp: string;
}

const EXAMPLE_PROMPTS = [
  'Rahul spent ₹4,500 via GPay at Kaza Eco Lodge for Spiti stay today, and Nitin took ₹20,000 cash for Jaipur trip float',
  'Add a new company account for Mehul as Operations Manager, set opening cash balance to ₹1,50,000, and log ₹12,000 taken via NetBanking by Mehul',
  'Received ₹85,000 via NetBanking from Client Booking #AT-512 for Leh tour package',
];

export function SmartAiView({
  currentUser,
  token,
  onStoreUpdated,
  onNavigateExcel,
}: SmartAiViewProps) {
  const isAdmin = currentUser.role === 'admin';

  const [prompt, setPrompt] = useState('');
  const [autoApply, setAutoApply] = useState(true);
  const [loading, setLoading] = useState(false);
  const [applyingPreview, setApplyingPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pendingPlan, setPendingPlan] = useState<{
    prompt: string;
    summary: string;
    explanation: string;
    actions: AiAction[];
  } | null>(null);

  const [history, setHistory] = useState<AiExecutionRecord[]>([]);

  async function handleRunAi(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPendingPlan(null);

    const trimmed = prompt.trim();
    if (trimmed.length < 3) {
      setError('Enter an accounting instruction, receipt text, or ledger update for Smart AI.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/ai/command', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
        body: JSON.stringify({
          prompt: trimmed,
          autoApply,
          mode: 'command',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Smart AI request failed.');
        return;
      }

      if (data.autoApplied && data.store) {
        const appliedList: AppliedAiActionResult[] = Array.isArray(data.applied) ? data.applied : [];
        const warningList: string[] = Array.isArray(data.warnings) ? data.warnings : [];
        if (appliedList.length === 0) {
          setError(
            warningList.join(' ') ||
              'Smart AI could not apply any valid changes from that instruction. Please include clear amounts and details.',
          );
          return;
        }
        onStoreUpdated(data.store);
        setHistory((prev) => [
          {
            id: `ai-${Date.now()}`,
            prompt: trimmed,
            summary: data.summary ?? 'Changes applied.',
            explanation: data.explanation ?? '',
            applied: appliedList,
            warnings: warningList,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
          ...prev,
        ]);
        setPrompt('');
      } else {
        setPendingPlan({
          prompt: trimmed,
          summary: data.summary ?? 'Planned actions ready for review.',
          explanation: data.explanation ?? '',
          actions: Array.isArray(data.actions) ? data.actions : [],
        });
      }
    } catch {
      setError('Network error while contacting Smart AI.');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmPendingPlan() {
    if (!pendingPlan || pendingPlan.actions.length === 0) return;
    setError(null);
    setApplyingPreview(true);
    try {
      const res = await fetch('/api/ai/apply', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Atlas-Account': token,
        },
        body: JSON.stringify({ actions: pendingPlan.actions }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Could not apply Smart AI changes.');
        return;
      }
      if (data.store) {
        onStoreUpdated(data.store);
      }
      setHistory((prev) => [
        {
          id: `ai-${Date.now()}`,
          prompt: pendingPlan.prompt,
          summary: pendingPlan.summary,
          explanation: pendingPlan.explanation,
          applied: Array.isArray(data.applied) ? data.applied : [],
          warnings: Array.isArray(data.warnings) ? data.warnings : [],
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
        ...prev,
      ]);
      setPendingPlan(null);
      setPrompt('');
    } catch {
      setError('Network error while applying Smart AI changes.');
    } finally {
      setApplyingPreview(false);
    }
  }

  function describeAction(action: AiAction): string {
    switch (action.kind) {
      case 'create_account':
        return `Create Account: ${action.name} (${action.designation}, ${action.role === 'admin' ? 'Admin' : 'Account Holder'})`;
      case 'create_transaction':
        return `${action.type.toUpperCase()} ₹${Number(action.amount).toLocaleString('en-IN')} · ${action.accountName} · ${action.paymentMode} · ${action.payee}`;
      case 'delete_transaction':
        return `Delete Transaction ${action.transactionId} (${action.reason})`;
      case 'update_opening_balance':
        return `Set Opening Cash Balance to ₹${Number(action.openingBalance).toLocaleString('en-IN')}`;
      case 'create_salary':
        return `Lock Salary: ${action.employeeName} (${action.roleTitle}) at ₹${Number(action.initialSalary).toLocaleString('en-IN')}/mo`;
      case 'revise_salary':
        return `Revise Salary: ${action.employeeName} (${action.direction === 'decrement' ? '-' : '+'}₹${Number(action.amount).toLocaleString('en-IN')})`;
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Smart AI Accounting Copilot
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Describe any expense, receipt, bank alert, new account, balance update, or salary revision — Smart AI understands it and updates the ledger automatically.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={onNavigateExcel}
            className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 whitespace-nowrap cursor-pointer"
          >
            Analyze Excel / CSV with AI
          </button>
        )}
      </div>

      {!isAdmin ? (
        <div className="bg-slate-100 border border-slate-200 rounded-xl p-5 text-xs text-slate-700">
          View-only mode: Switch to an Admin account in the sidebar to run Smart AI ledger updates or Excel auto-imports.
        </div>
      ) : (
        <section
          aria-label="Smart AI instruction prompt"
          className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
        >
          <form onSubmit={handleRunAi} className="space-y-4">
            <div>
              <label
                htmlFor="smart-ai-prompt"
                className="block text-xs font-semibold text-slate-800 mb-1.5"
              >
                Accounting Instruction, Receipt Text, or Multi-Entry Note
              </label>
              <textarea
                id="smart-ai-prompt"
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Example: Rahul spent 4500 via GPay at Kaza Eco Lodge for Spiti stay, and Nitin took 20000 cash for Jaipur float..."
                className="w-full p-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoApply}
                  onChange={(e) => setAutoApply(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                />
                <span>Understand &amp; apply changes automatically</span>
              </label>

              <div className="flex items-center gap-2">
                {prompt && (
                  <button
                    type="button"
                    onClick={() => {
                      setPrompt('');
                      setError(null);
                      setPendingPlan(null);
                    }}
                    className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Clear</span>
                  </button>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {loading
                      ? 'Analyzing & Updating...'
                      : autoApply
                        ? 'Understand & Apply Now'
                        : 'Preview AI Plan'}
                  </span>
                </button>
              </div>
            </div>
          </form>

          <div className="pt-3 border-t border-slate-100 space-y-2">
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Quick Examples
            </span>
            <div className="flex flex-wrap gap-2">
              {EXAMPLE_PROMPTS.map((ex, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setPrompt(ex)}
                  className="text-left text-xs px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {pendingPlan && (
            <div className="p-4 rounded-xl border border-slate-300 bg-slate-50 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-900">
                    {pendingPlan.summary}
                  </h3>
                  {pendingPlan.explanation && (
                    <p className="text-xs text-slate-600 mt-0.5">{pendingPlan.explanation}</p>
                  )}
                </div>

                {pendingPlan.actions.length > 0 && (
                  <button
                    type="button"
                    disabled={applyingPreview}
                    onClick={handleConfirmPendingPlan}
                    className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {applyingPreview
                        ? 'Applying...'
                        : `Apply ${pendingPlan.actions.length} Change${pendingPlan.actions.length === 1 ? '' : 's'}`}
                    </span>
                  </button>
                )}
              </div>

              {pendingPlan.actions.length === 0 ? (
                <p className="text-xs text-slate-600">
                  No actionable ledger changes were detected. Try including an amount, person, or target setting.
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs text-slate-800">
                  {pendingPlan.actions.map((act, idx) => (
                    <li
                      key={idx}
                      className="px-3 py-2 rounded-lg bg-white border border-slate-200 font-medium"
                    >
                      {describeAction(act)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      )}

      {history.length > 0 && (
        <section
          aria-label="Smart AI applied changes log"
          className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
        >
          <h3 className="font-display text-base font-bold text-slate-900">
            Recent Smart AI Changes
          </h3>
          <div className="space-y-3">
            {history.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                    <span>{item.summary}</span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">{item.timestamp}</span>
                </div>
                <p className="text-xs text-slate-600">&ldquo;{item.prompt}&rdquo;</p>
                {item.applied.length > 0 && (
                  <ul className="space-y-1 pt-1">
                    {item.applied.map((res, idx) => (
                      <li key={idx} className="text-xs font-medium text-emerald-800">
                        • {res.summary}
                      </li>
                    ))}
                  </ul>
                )}
                {item.warnings.length > 0 && (
                  <ul className="space-y-1 pt-1">
                    {item.warnings.map((w, idx) => (
                      <li key={idx} className="text-xs text-amber-700">
                        Note: {w}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
