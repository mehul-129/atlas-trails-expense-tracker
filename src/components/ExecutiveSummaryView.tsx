import React, { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { formatINR } from '../lib/finance.ts';
import type {
  AccountLedgerSummary,
  CompanyCashSummary,
  PeriodMetrics,
} from '../lib/types.ts';

interface ExecutiveSummaryViewProps {
  cashSummary: CompanyCashSummary;
  monthMetrics: PeriodMetrics;
  quarterMetrics: PeriodMetrics;
  accountSummaries: AccountLedgerSummary[];
  onNavigateLedgers: (accountId?: string) => void;
  onNavigatePaymentModes: () => void;
}

export function ExecutiveSummaryView({
  cashSummary,
  monthMetrics,
  quarterMetrics,
  accountSummaries,
  onNavigateLedgers,
  onNavigatePaymentModes,
}: ExecutiveSummaryViewProps) {
  const [period, setPeriod] = useState<'month' | 'quarter'>('month');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const activeMetrics = period === 'month' ? monthMetrics : quarterMetrics;

  const maxSeriesVal = useMemo(() => {
    let max = 0;
    for (const pt of activeMetrics.series) {
      if (pt.revenue > max) max = pt.revenue;
      if (pt.cost > max) max = pt.cost;
    }
    return max > 0 ? max : 100000;
  }, [activeMetrics]);

  // SVG chart geometry for clean Revenue vs Cost bars + Net Profit trend line
  const chartWidth = 640;
  const chartHeight = 230;
  const padLeft = 18;
  const padRight = 18;
  const padTop = 20;
  const padBottom = 38;
  const innerW = chartWidth - padLeft - padRight;
  const innerH = chartHeight - padTop - padBottom;

  const count = Math.max(activeMetrics.series.length, 1);
  const groupW = innerW / count;
  const barW = Math.min(34, groupW * 0.28);

  const profitLinePoints = activeMetrics.series
    .map((pt, i) => {
      const cx = padLeft + i * groupW + groupW / 2;
      const clampedProfit = Math.max(0, pt.profit);
      const y = padTop + innerH - (clampedProfit / maxSeriesVal) * innerH;
      return `${cx},${y}`;
    })
    .join(' ');

  const hoveredPoint = hoveredIdx !== null ? activeMetrics.series[hoveredIdx] : null;

  return (
    <div className="space-y-6">
      {/* Company Cash Position Cards */}
      <section
        aria-label="Company cash position"
        className="grid grid-cols-1 md:grid-cols-3 gap-4"
      >
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <span className="text-xs font-semibold text-slate-500 block">
            Money Available in Company Account
          </span>
          <span
            className={`font-mono tabular-nums text-2xl sm:text-3xl font-bold block ${
              cashSummary.totalMoneyAvailableInCompany >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {formatINR(cashSummary.totalMoneyAvailableInCompany)}
          </span>
          <span className="text-xs text-slate-600 block">
            Available cash balance · Opening {formatINR(cashSummary.openingBalance)} + Inflow{' '}
            {formatINR(cashSummary.totalRevenueInflow)}
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <span className="text-xs font-semibold text-slate-500 block">
            Total Expenses Incurred
          </span>
          <span className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-slate-900 block">
            {formatINR(cashSummary.totalExpensesIncurred)}
          </span>
          <button
            type="button"
            onClick={onNavigatePaymentModes}
            className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Inspect UPI, NetBanking &amp; Cash split</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <span className="text-xs font-semibold text-slate-500 block">
            Pending Receivables vs. Payables ({accountSummaries.length} Accounts)
          </span>
          <div className="grid grid-cols-2 gap-3 pt-0.5">
            <div>
              <span className="text-[11px] text-slate-500 block">
                Receivable from Members
              </span>
              <span className="font-mono tabular-nums text-lg font-bold text-amber-700">
                {formatINR(cashSummary.totalReceivableFromMembers)}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">
                Payable to Members
              </span>
              <span className="font-mono tabular-nums text-lg font-bold text-emerald-700">
                {formatINR(cashSummary.totalPayableToMembers)}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigateLedgers()}
            className="text-xs font-semibold text-slate-700 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Open Account Statements</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Monthly & Quarterly Profit & Cost Summary */}
      <section
        aria-label="Profit and cost summary"
        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
              Profit &amp; Cost Summary
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {hoveredPoint
                ? `${hoveredPoint.label} · Revenue ${formatINR(hoveredPoint.revenue)} · Cost ${formatINR(hoveredPoint.cost)} · Net ${formatINR(hoveredPoint.profit)}`
                : 'Compare Total Revenue/Inflow, Total Cost/Expenses, and Net Profit'}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Period selector"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200"
          >
            <button
              type="button"
              role="tab"
              aria-selected={period === 'month'}
              onClick={() => {
                setPeriod('month');
                setHoveredIdx(null);
              }}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                period === 'month'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              This Month
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={period === 'quarter'}
              onClick={() => {
                setPeriod('quarter');
                setHoveredIdx(null);
              }}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                period === 'quarter'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              This Quarter
            </button>
          </div>
        </div>

        {/* Period KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-y border-slate-100 py-4">
          <div>
            <span className="text-xs text-slate-500 block">Total Revenue / Inflow</span>
            <span className="font-mono tabular-nums text-xl font-bold text-slate-900 mt-0.5 block">
              {formatINR(activeMetrics.totalRevenue)}
            </span>
          </div>
          <div>
            <span className="text-xs text-slate-500 block">Total Cost / Expenses</span>
            <span className="font-mono tabular-nums text-xl font-bold text-red-700 mt-0.5 block">
              {formatINR(activeMetrics.totalCost)}
            </span>
          </div>
          <div>
            <span className="text-xs text-slate-500 block">Net Profit</span>
            <span
              className={`font-mono tabular-nums text-xl font-bold mt-0.5 block ${
                activeMetrics.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {formatINR(activeMetrics.netProfit)}
            </span>
          </div>
        </div>

        {/* Bar + Profit Line SVG Visualization */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-end gap-5 text-xs text-slate-600">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-slate-900 inline-block" aria-hidden="true" />
              Revenue / Inflow
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-600 inline-block" aria-hidden="true" />
              Cost / Expenses
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-emerald-600 inline-block" aria-hidden="true" />
              Net Profit Trend
            </span>
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              className="w-full min-w-[460px] h-56"
              role="img"
              aria-label={`Profit and cost comparison chart for ${period === 'month' ? 'this month' : 'this quarter'}`}
            >
              {/* Horizontal baseline grid */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const y = padTop + innerH - frac * innerH;
                return (
                  <line
                    key={frac}
                    x1={padLeft}
                    y1={y}
                    x2={chartWidth - padRight}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeWidth="1"
                  />
                );
              })}

              {/* Bars per period bucket */}
              {activeMetrics.series.map((pt, i) => {
                const groupX = padLeft + i * groupW;
                const centerX = groupX + groupW / 2;
                const revH = (pt.revenue / maxSeriesVal) * innerH;
                const costH = (pt.cost / maxSeriesVal) * innerH;
                const isHovered = hoveredIdx === i;

                return (
                  <g
                    key={pt.label}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(i)}
                    onMouseLeave={() => setHoveredIdx(null)}
                  >
                    <rect
                      x={groupX + 4}
                      y={padTop}
                      width={groupW - 8}
                      height={innerH}
                      fill={isHovered ? '#f8fafc' : 'transparent'}
                      rx="6"
                    />
                    {/* Revenue bar */}
                    <rect
                      x={centerX - barW - 3}
                      y={padTop + innerH - revH}
                      width={barW}
                      height={Math.max(revH, 2)}
                      fill="#0f172a"
                      rx="3"
                    />
                    {/* Cost bar */}
                    <rect
                      x={centerX + 3}
                      y={padTop + innerH - costH}
                      width={barW}
                      height={Math.max(costH, 2)}
                      fill="#d97706"
                      rx="3"
                    />
                    <text
                      x={centerX}
                      y={chartHeight - 12}
                      textAnchor="middle"
                      fontSize="11"
                      fill="#475569"
                      fontFamily="DM Sans, sans-serif"
                    >
                      {pt.label}
                    </text>
                  </g>
                );
              })}

              {/* Profit trend line */}
              {activeMetrics.series.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#059669"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={profitLinePoints}
                />
              )}
              {activeMetrics.series.map((pt, i) => {
                const cx = padLeft + i * groupW + groupW / 2;
                const clampedProfit = Math.max(0, pt.profit);
                const cy = padTop + innerH - (clampedProfit / maxSeriesVal) * innerH;
                return (
                  <circle
                    key={`${pt.label}-dot`}
                    cx={cx}
                    cy={cy}
                    r="4"
                    fill="#059669"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                );
              })}
            </svg>
          </div>
        </div>
      </section>

      {/* Quick Receivables & Payables Overview across Company Accounts */}
      <section
        aria-label="Company accounts receivables and payables snapshot"
        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Account Holders Receivables &amp; Payables
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any member to open their full statement or record a +/- adjustment.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateLedgers()}
            className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap cursor-pointer"
          >
            View All Statements
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {accountSummaries.map((s) => {
            const badgeColor =
              s.status === 'owes_company'
                ? 'text-amber-700'
                : s.status === 'receivable_from_company'
                  ? 'text-emerald-700'
                  : 'text-slate-600';

            return (
              <button
                key={s.account.id}
                type="button"
                onClick={() => onNavigateLedgers(s.account.id)}
                className="text-left p-4 rounded-xl border border-slate-200 hover:border-slate-300 hover:bg-slate-50/70 transition-colors space-y-2 cursor-pointer"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-display font-bold text-sm text-slate-900">
                    {s.account.name}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {s.transactionCount} {s.transactionCount === 1 ? 'entry' : 'entries'}
                  </span>
                </div>
                <div className="text-xs text-slate-600 flex items-center justify-between">
                  <span>Taken:</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {formatINR(s.moneyTakenFromCompany)}
                  </span>
                </div>
                <div className="text-xs text-slate-600 flex items-center justify-between">
                  <span>Spent/Given:</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {formatINR(s.moneyGivenOrSpentForCompany)}
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-100 flex items-baseline justify-between gap-2">
                  <span className={`text-[11px] font-semibold ${badgeColor}`}>
                    {s.statusLabel}
                  </span>
                  <span className={`font-mono tabular-nums text-sm font-bold ${badgeColor}`}>
                    {formatINR(s.netAmount)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
