import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Play, RotateCcw, Sparkles } from 'lucide-react';
import type { AiAction, AppliedAiActionResult } from '../lib/aiActions.ts';
import { applyAiActionsToDb } from '../lib/firestoreStore.ts';
import type { AccountHolder, LedgerTransaction, SalaryRecord } from '../lib/types.ts';

interface SmartAiViewProps {
  accounts: AccountHolder[];
  openingBalance: number;
  transactions: LedgerTransaction[];
  salaries: SalaryRecord[];
  lockedMonths: string[];
  currentUser: AccountHolder;
  ownerUid: string;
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
  accounts,
  openingBalance,
  transactions,
  salaries,
  lockedMonths,
  currentUser,
  ownerUid,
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
          'X-Atlas-Account': currentUser.id,
        },
        body: JSON.stringify({
          prompt: trimmed,
          autoApply: false,
          stateless: true,
          mode: 'command',
          actor: currentUser,
          store: {
            accounts,
            openingBalance,
            transactions,
            salaries,
            lockedMonths,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Smart AI request failed.');
        return;
      }

      const actions: AiAction[] = Array.isArray(data.actions) ? data.actions : [];

      if (autoApply && actions.length > 0) {
        const exec = await applyAiActionsToDb({
          ownerUid,
          actor: currentUser,
          current: {
            accounts,
            openingBalance,
            transactions,
            salaries,
            lockedMonths,
          },
          actions,
          auditActionLabel: 'Smart AI Executed',
        });

        if (exec.applied.length === 0) {
          setError(
            exec.warnings.join(' ') ||
              'Smart AI could not apply any valid changes from that instruction. Please include clear amounts and details.',
          );
          return;
        }
        setHistory((prev) => [
          {
            id: `ai-${Date.now()}`,
            prompt: trimmed,
            summary: data.summary ?? 'Changes applied.',
            explanation: data.explanation ?? '',
            applied: exec.applied,
            warnings: exec.warnings,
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
          actions,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error while contacting Smart AI.');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmPendingPlan() {
    if (!pendingPlan || pendingPlan.actions.length === 0) return;
    setError(null);
    setApplyingPreview(true);
    try {
      const exec = await applyAiActionsToDb({
        ownerUid,
        actor: currentUser,
        current: {
          accounts,
          openingBalance,
          transactions,
          salaries,
          lockedMonths,
        },
        actions: pendingPlan.actions,
        auditActionLabel: 'Smart AI Applied',
      });

      setHistory((prev) => [
        {
          id: `ai-${Date.now()}`,
          prompt: pendingPlan.prompt,
          summary: pendingPlan.summary,
          explanation: pendingPlan.explanation,
          applied: exec.applied,
          warnings: exec.warnings,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
        ...prev,
      ]);
      setPendingPlan(null);
      setPrompt('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not apply Smart AI changes.');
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
          <h2 className="font-serif text-xl font-semibold text-[#8E352E]">
            Smart AI Accounting Copilot
          </h2>
          <p className="text-xs text-[#6E5649] mt-0.5">
            Describe any expense, receipt, bank alert, new account, balance update, or salary revision — Smart AI understands it and saves it to Firestore automatically.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={onNavigateExcel}
            className="h-9 px-3.5 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] hover:bg-[#F5ECE0] text-xs font-semibold text-[#2C1A15] whitespace-nowrap cursor-pointer shadow-xs"
          >
            Analyze Excel / CSV with AI
          </button>
        )}
      </div>

      {!isAdmin ? (
        <div className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl p-5 text-xs text-[#6E5649] shadow-atlas">
          View-only mode: Switch to an Admin account in the sidebar to run Smart AI ledger updates or Excel auto-imports.
        </div>
      ) : (
        <section
          aria-label="Smart AI instruction prompt"
          className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas p-5 sm:p-6 space-y-4"
        >
          <form onSubmit={handleRunAi} className="space-y-4">
            <div>
              <label
                htmlFor="smart-ai-prompt"
                className="block text-xs font-semibold text-[#2C1A15] mb-1.5"
              >
                Accounting Instruction, Receipt Text, or Multi-Entry Note
              </label>
              <textarea
                id="smart-ai-prompt"
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Example: Rahul spent 4500 via GPay at Kaza Eco Lodge for Spiti stay, and Nitin took 20000 cash for Jaipur float..."
                className="w-full p-3.5 rounded-2xl border border-[#E4D5C3] bg-[#FFFDF9] text-sm text-[#2C1A15] placeholder-[#6E5649]/60 focus:outline-none focus:ring-2 focus:ring-[#C45D28]/30 focus:border-[#C45D28]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#2C1A15] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoApply}
                  onChange={(e) => setAutoApply(e.target.checked)}
                  className="w-4 h-4 rounded border-[#E4D5C3] accent-[#C45D28]"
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
                    className="h-9 px-3 rounded-xl border border-[#E4D5C3] bg-[#FFFDF9] hover:bg-[#F5ECE0] text-xs font-medium text-[#2C1A15] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Clear</span>
                  </button>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="h-9 px-4 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] disabled:opacity-60 text-xs font-semibold text-[#FFFDF9] inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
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

          <div className="pt-3 border-t border-[#E4D5C3]/70 space-y-2">
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-[#6E5649]">
              Quick Examples
            </span>
            <div className="flex flex-wrap gap-2">
              {EXAMPLE_PROMPTS.map((ex, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setPrompt(ex)}
                  className="text-left text-xs px-3 py-1.5 rounded-xl border border-[#E4D5C3] bg-[#F5ECE0]/60 hover:bg-[#F5ECE0] text-[#2C1A15] cursor-pointer transition-colors"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-[#FBEAEA] border border-[#F0C8C8] text-xs font-medium text-[#9E2A2B] flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {pendingPlan && (
            <div className="p-4 rounded-2xl border border-[#C45D28]/40 bg-[#F5ECE0]/55 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-serif text-base font-semibold text-[#8E352E]">
                    {pendingPlan.summary}
                  </h3>
                  {pendingPlan.explanation && (
                    <p className="text-xs text-[#6E5649] mt-0.5">{pendingPlan.explanation}</p>
                  )}
                </div>

                {pendingPlan.actions.length > 0 && (
                  <button
                    type="button"
                    disabled={applyingPreview}
                    onClick={handleConfirmPendingPlan}
                    className="h-9 px-3.5 rounded-xl bg-[#C45D28] hover:bg-[#A84B1D] disabled:opacity-60 text-xs font-semibold text-[#FFFDF9] inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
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
                <p className="text-xs text-[#6E5649]">
                  No actionable ledger changes were detected. Try including an amount, person, or target setting.
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs text-[#2C1A15]">
                  {pendingPlan.actions.map((act, idx) => (
                    <li
                      key={idx}
                      className="px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E4D5C3] font-medium"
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
          className="bg-[#FFFDF9] border border-[#E4D5C3] rounded-2xl shadow-atlas p-5 sm:p-6 space-y-4"
        >
          <h3 className="font-serif text-lg font-semibold text-[#8E352E]">
            Recent Smart AI Changes
          </h3>
          <div className="space-y-3">
            {history.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-xl border border-[#E4D5C3] bg-[#F5ECE0]/45 space-y-2"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-xs font-bold text-[#2C1A15] flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-[#2E6F40] shrink-0" aria-hidden="true" />
                    <span>{item.summary}</span>
                  </span>
                  <span className="text-[11px] font-mono text-[#6E5649]">{item.timestamp}</span>
                </div>
                <p className="text-xs text-[#6E5649]">&ldquo;{item.prompt}&rdquo;</p>
                {item.applied.length > 0 && (
                  <ul className="space-y-1 pt-1">
                    {item.applied.map((res, idx) => (
                      <li key={idx} className="text-xs font-medium text-[#2E6F40]">
                        • {res.summary}
                      </li>
                    ))}
                  </ul>
                )}
                {item.warnings.length > 0 && (
                  <ul className="space-y-1 pt-1">
                    {item.warnings.map((w, idx) => (
                      <li key={idx} className="text-xs text-[#B4690E]">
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
