import type {
  AccountHolder,
  BalanceSheetReport,
  CashBankBookRow,
  ChartAccount,
  FinancialYearId,
  GstMode,
  GstRate,
  GstSummaryReport,
  LedgerTransaction,
  ProfitAndLossReport,
  TrialBalanceRow,
  VoucherLine,
  VoucherType,
} from './types.ts';

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export const STATIC_CHART_OF_ACCOUNTS: ChartAccount[] = [
  // Assets
  {
    id: 'coa-bank',
    code: '1001',
    name: 'Company Bank Account',
    group: 'Asset',
    subGroup: 'Cash & Bank',
    normalBalance: 'Dr',
  },
  {
    id: 'coa-cash',
    code: '1002',
    name: 'Cash-in-Hand',
    group: 'Asset',
    subGroup: 'Cash & Bank',
    normalBalance: 'Dr',
  },
  {
    id: 'coa-gst-itc',
    code: '1101',
    name: 'GST Input Tax Credit (ITC)',
    group: 'Asset',
    subGroup: 'Taxes & Credits',
    normalBalance: 'Dr',
  },
  {
    id: 'coa-tds-receivable',
    code: '1102',
    name: 'TDS Receivable',
    group: 'Asset',
    subGroup: 'Taxes & Credits',
    normalBalance: 'Dr',
  },
  {
    id: 'coa-security-deposit',
    code: '1201',
    name: 'Security Deposits',
    group: 'Asset',
    subGroup: 'Current Assets',
    normalBalance: 'Dr',
  },

  // Liabilities & Capital
  {
    id: 'coa-capital',
    code: '2001',
    name: 'Capital & Opening Equity',
    group: 'Liability',
    subGroup: 'Capital & Equity',
    normalBalance: 'Cr',
  },
  {
    id: 'coa-vendor-payable',
    code: '2101',
    name: 'Vendor Payables',
    group: 'Liability',
    subGroup: 'Current Liabilities',
    normalBalance: 'Cr',
  },
  {
    id: 'coa-salaries-payable',
    code: '2102',
    name: 'Salaries Payable',
    group: 'Liability',
    subGroup: 'Current Liabilities',
    normalBalance: 'Cr',
  },
  {
    id: 'coa-gst-output',
    code: '2201',
    name: 'GST Output Payable',
    group: 'Liability',
    subGroup: 'Tax Liabilities',
    normalBalance: 'Cr',
  },
  {
    id: 'coa-tds-payable',
    code: '2202',
    name: 'TDS Payable',
    group: 'Liability',
    subGroup: 'Tax Liabilities',
    normalBalance: 'Cr',
  },

  // Income
  {
    id: 'coa-tour-revenue',
    code: '3001',
    name: 'Tour Packages Revenue',
    group: 'Income',
    subGroup: 'Direct Income',
    normalBalance: 'Cr',
  },
  {
    id: 'coa-commission',
    code: '3002',
    name: 'Ticketing / Booking Commission',
    group: 'Income',
    subGroup: 'Direct Income',
    normalBalance: 'Cr',
  },
  {
    id: 'coa-other-income',
    code: '3101',
    name: 'Other Operating Income',
    group: 'Income',
    subGroup: 'Indirect Income',
    normalBalance: 'Cr',
  },

  // Expenses — Direct Costs
  {
    id: 'coa-exp-travel',
    code: '4001',
    name: 'Travel & Transport',
    group: 'Expense',
    subGroup: 'Direct Costs',
    normalBalance: 'Dr',
  },
  {
    id: 'coa-exp-hotel',
    code: '4002',
    name: 'Hotel & Stay',
    group: 'Expense',
    subGroup: 'Direct Costs',
    normalBalance: 'Dr',
  },
  {
    id: 'coa-exp-vendor',
    code: '4003',
    name: 'Vendor / Guide Payments',
    group: 'Expense',
    subGroup: 'Direct Costs',
    normalBalance: 'Dr',
  },
  {
    id: 'coa-exp-food',
    code: '4004',
    name: 'Food & Catering',
    group: 'Expense',
    subGroup: 'Direct Costs',
    normalBalance: 'Dr',
  },
  {
    id: 'coa-exp-permits',
    code: '4005',
    name: 'Permits & Tickets',
    group: 'Expense',
    subGroup: 'Direct Costs',
    normalBalance: 'Dr',
  },

  // Expenses — Indirect Expenses
  {
    id: 'coa-exp-marketing',
    code: '4101',
    name: 'Marketing',
    group: 'Expense',
    subGroup: 'Indirect Expenses',
    normalBalance: 'Dr',
  },
  {
    id: 'coa-exp-office',
    code: '4102',
    name: 'Office & Admin',
    group: 'Expense',
    subGroup: 'Indirect Expenses',
    normalBalance: 'Dr',
  },
  {
    id: 'coa-exp-salaries',
    code: '4103',
    name: 'Salaries & Wages',
    group: 'Expense',
    subGroup: 'Indirect Expenses',
    normalBalance: 'Dr',
  },
];

export function getMemberCoaId(accountId: string): string {
  return `coa-member-${accountId}`;
}

export function buildChartOfAccounts(accounts: AccountHolder[]): ChartAccount[] {
  const memberAccounts: ChartAccount[] = accounts.map((acc, index) => ({
    id: getMemberCoaId(acc.id),
    code: String(1301 + index),
    name: `Member Ledger — ${acc.name}`,
    group: 'Asset',
    subGroup: 'Member Balances',
    normalBalance: 'Dr',
    linkedMemberId: acc.id,
  }));

  return [...STATIC_CHART_OF_ACCOUNTS, ...memberAccounts];
}

export function resolveCoaForCategory(
  category: string,
  type: LedgerTransaction['type'],
  explicitCoaId?: string,
  coaList: ChartAccount[] = STATIC_CHART_OF_ACCOUNTS,
): ChartAccount {
  if (explicitCoaId) {
    const exact = coaList.find((c) => c.id === explicitCoaId);
    if (exact) return exact;
  }

  const c = category.trim().toLowerCase();

  if (type === 'revenue') {
    if (c.includes('commission') || c.includes('ticket')) {
      return coaList.find((x) => x.id === 'coa-commission') ?? STATIC_CHART_OF_ACCOUNTS[10];
    }
    if (c.includes('other') || c.includes('interest') || c.includes('refund')) {
      return coaList.find((x) => x.id === 'coa-other-income') ?? STATIC_CHART_OF_ACCOUNTS[12];
    }
    return coaList.find((x) => x.id === 'coa-tour-revenue') ?? STATIC_CHART_OF_ACCOUNTS[10];
  }

  if (c.includes('travel') || c.includes('fleet') || c.includes('fuel') || c.includes('transport') || c.includes('cab')) {
    return coaList.find((x) => x.id === 'coa-exp-travel')!;
  }
  if (c.includes('hotel') || c.includes('stay') || c.includes('lodge') || c.includes('resort')) {
    return coaList.find((x) => x.id === 'coa-exp-hotel')!;
  }
  if (c.includes('vendor') || c.includes('guide') || c.includes('operator')) {
    return coaList.find((x) => x.id === 'coa-exp-vendor')!;
  }
  if (c.includes('food') || c.includes('meal') || c.includes('catering')) {
    return coaList.find((x) => x.id === 'coa-exp-food')!;
  }
  if (c.includes('permit') || c.includes('ticket') || c.includes('pass')) {
    return coaList.find((x) => x.id === 'coa-exp-permits')!;
  }
  if (c.includes('marketing') || c.includes('ads') || c.includes('promo')) {
    return coaList.find((x) => x.id === 'coa-exp-marketing')!;
  }
  if (c.includes('salar') || c.includes('wage') || c.includes('payroll')) {
    return coaList.find((x) => x.id === 'coa-exp-salaries')!;
  }
  if (c.includes('security') || c.includes('deposit')) {
    return coaList.find((x) => x.id === 'coa-security-deposit')!;
  }

  return coaList.find((x) => x.id === 'coa-exp-office')!;
}

export function calculateGstBreakdown(params: {
  amount: number;
  gstRate?: GstRate;
  gstMode?: GstMode;
  isInclusive?: boolean;
  tdsRate?: number;
}): {
  baseAmount: number;
  gstRate: GstRate;
  gstMode: GstMode;
  gstAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  tdsRate: number;
  tdsAmount: number;
  totalAmount: number;
} {
  const gstRate: GstRate =
    params.gstRate === 5 || params.gstRate === 12 || params.gstRate === 18 ? params.gstRate : 0;
  const gstMode: GstMode = params.gstMode === 'igst' ? 'igst' : 'cgst_sgst';
  const tdsRate =
    typeof params.tdsRate === 'number' && Number.isFinite(params.tdsRate) && params.tdsRate > 0
      ? Math.min(30, round2(params.tdsRate))
      : 0;
  const rawAmt = round2(Math.max(0, params.amount));

  let baseAmount = rawAmt;
  let gstAmount = 0;
  let totalAmount = rawAmt;

  if (gstRate > 0) {
    if (params.isInclusive === false) {
      baseAmount = rawAmt;
      gstAmount = round2((baseAmount * gstRate) / 100);
      totalAmount = round2(baseAmount + gstAmount);
    } else {
      baseAmount = round2(rawAmt / (1 + gstRate / 100));
      gstAmount = round2(rawAmt - baseAmount);
      totalAmount = rawAmt;
    }
  }

  const cgstAmount = gstMode === 'cgst_sgst' ? round2(gstAmount / 2) : 0;
  const sgstAmount = gstMode === 'cgst_sgst' ? round2(gstAmount - cgstAmount) : 0;
  const igstAmount = gstMode === 'igst' ? gstAmount : 0;
  const tdsAmount = tdsRate > 0 ? round2((baseAmount * tdsRate) / 100) : 0;

  return {
    baseAmount,
    gstRate,
    gstMode,
    gstAmount,
    cgstAmount,
    sgstAmount,
    igstAmount,
    tdsRate,
    tdsAmount,
    totalAmount,
  };
}

export function getIndianFyCode(dateIso: string): string {
  const year = Number(dateIso.slice(0, 4)) || 2026;
  const month = Number(dateIso.slice(5, 7)) || 4;
  const startYear = month >= 4 ? year : year - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}-${String(endYear).slice(-2)}`;
}

export function getFinancialYearRange(fy: FinancialYearId): {
  start: string | null;
  end: string | null;
  label: string;
} {
  if (fy === 'FY2026-27') {
    return { start: '2026-04-01', end: '2027-03-31', label: 'FY 2026-27 (Apr 2026 – Mar 2027)' };
  }
  if (fy === 'FY2025-26') {
    return { start: '2025-04-01', end: '2026-03-31', label: 'FY 2025-26 (Apr 2025 – Mar 2026)' };
  }
  return { start: null, end: null, label: 'All Financial Years' };
}

export function inferVoucherType(tx: Pick<LedgerTransaction, 'type' | 'voucherType' | 'contraDirection'>): VoucherType {
  if (
    tx.voucherType === 'Payment' ||
    tx.voucherType === 'Receipt' ||
    tx.voucherType === 'Journal' ||
    tx.voucherType === 'Contra'
  ) {
    return tx.voucherType;
  }
  if (tx.contraDirection) return 'Contra';
  if (tx.type === 'revenue') return 'Receipt';
  if (tx.type === 'given') return 'Journal';
  return 'Payment';
}

export function generateVoucherNumber(
  voucherType: VoucherType,
  existingTransactions: Pick<LedgerTransaction, 'voucherNumber'>[],
  dateIso: string,
): string {
  const fyCode = getIndianFyCode(dateIso);
  const prefix =
    voucherType === 'Payment'
      ? 'PMT'
      : voucherType === 'Receipt'
        ? 'RCT'
        : voucherType === 'Contra'
          ? 'CNT'
          : 'JV';

  const pattern = new RegExp(`^AT/${fyCode}/${prefix}-(\\d+)$`, 'i');
  let maxSeq = 0;
  for (const tx of existingTransactions) {
    if (!tx.voucherNumber) continue;
    const match = tx.voucherNumber.trim().match(pattern);
    if (match) {
      const seq = Number(match[1]);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }

  return `AT/${fyCode}/${prefix}-${String(maxSeq + 1).padStart(3, '0')}`;
}

export function areVoucherLinesBalanced(lines: VoucherLine[]): boolean {
  if (!Array.isArray(lines) || lines.length < 2) return false;
  let dr = 0;
  let cr = 0;
  for (const l of lines) {
    if (l.debit < 0 || l.credit < 0) return false;
    dr += l.debit;
    cr += l.credit;
  }
  return dr > 0 && Math.abs(dr - cr) < 0.02;
}

export function deriveVoucherLines(
  tx: LedgerTransaction,
  accounts: AccountHolder[],
): VoucherLine[] {
  if (tx.lines && areVoucherLinesBalanced(tx.lines)) {
    return tx.lines.map((l) => ({
      coaId: l.coaId,
      coaName: l.coaName,
      debit: round2(l.debit),
      credit: round2(l.credit),
    }));
  }

  const coaList = buildChartOfAccounts(accounts);
  const bankCoa = coaList.find((c) => c.id === 'coa-bank')!;
  const cashCoa = coaList.find((c) => c.id === 'coa-cash')!;
  const gstItcCoa = coaList.find((c) => c.id === 'coa-gst-itc')!;
  const gstOutCoa = coaList.find((c) => c.id === 'coa-gst-output')!;
  const cashOrBankCoa = tx.paymentMode === 'Cash' ? cashCoa : bankCoa;

  const total = round2(tx.amount);
  const voucherType = inferVoucherType(tx);

  // 1. Contra (Bank <-> Cash internal transfer)
  if (voucherType === 'Contra') {
    if (tx.contraDirection === 'cash_to_bank') {
      return [
        { coaId: bankCoa.id, coaName: bankCoa.name, debit: total, credit: 0 },
        { coaId: cashCoa.id, coaName: cashCoa.name, debit: 0, credit: total },
      ];
    }
    return [
      { coaId: cashCoa.id, coaName: cashCoa.name, debit: total, credit: 0 },
      { coaId: bankCoa.id, coaName: bankCoa.name, debit: 0, credit: total },
    ];
  }

  const memberCoa =
    coaList.find((c) => c.linkedMemberId === tx.accountId) ?? {
      id: getMemberCoaId(tx.accountId),
      name: `Member Ledger — ${tx.accountName}`,
    };

  const hasValidStoredSplit =
    typeof tx.baseAmount === 'number' &&
    typeof tx.gstAmount === 'number' &&
    Math.abs(round2(tx.baseAmount + tx.gstAmount) - total) < 0.05;

  const gstBreakdown = hasValidStoredSplit
    ? { baseAmount: round2(tx.baseAmount!), gstAmount: round2(tx.gstAmount!) }
    : calculateGstBreakdown({
        amount: total,
        gstRate: tx.gstRate ?? 0,
        gstMode: tx.gstMode ?? 'cgst_sgst',
        isInclusive: true,
      });

  // 2. Taken from Company (Advance / Float given to Member)
  if (tx.type === 'taken') {
    return [
      { coaId: memberCoa.id, coaName: memberCoa.name, debit: total, credit: 0 },
      { coaId: cashOrBankCoa.id, coaName: cashOrBankCoa.name, debit: 0, credit: total },
    ];
  }

  // 3. Given / Spent by Member for Company
  if (tx.type === 'given') {
    if (voucherType === 'Receipt') {
      // Cash/Bank returned by member back to company account
      return [
        { coaId: cashOrBankCoa.id, coaName: cashOrBankCoa.name, debit: total, credit: 0 },
        { coaId: memberCoa.id, coaName: memberCoa.name, debit: 0, credit: total },
      ];
    }
    const expCoa = resolveCoaForCategory(tx.category, 'given', tx.coaId, coaList);
    const lines: VoucherLine[] = [
      { coaId: expCoa.id, coaName: expCoa.name, debit: gstBreakdown.baseAmount, credit: 0 },
    ];
    if (gstBreakdown.gstAmount > 0) {
      lines.push({
        coaId: gstItcCoa.id,
        coaName: gstItcCoa.name,
        debit: gstBreakdown.gstAmount,
        credit: 0,
      });
    }
    lines.push({ coaId: memberCoa.id, coaName: memberCoa.name, debit: 0, credit: total });
    return lines;
  }

  // 4. Direct Company Expense
  if (tx.type === 'expense') {
    const expCoa = resolveCoaForCategory(tx.category, 'expense', tx.coaId, coaList);
    const lines: VoucherLine[] = [
      { coaId: expCoa.id, coaName: expCoa.name, debit: gstBreakdown.baseAmount, credit: 0 },
    ];
    if (gstBreakdown.gstAmount > 0) {
      lines.push({
        coaId: gstItcCoa.id,
        coaName: gstItcCoa.name,
        debit: gstBreakdown.gstAmount,
        credit: 0,
      });
    }
    lines.push({ coaId: cashOrBankCoa.id, coaName: cashOrBankCoa.name, debit: 0, credit: total });
    return lines;
  }

  // 5. Revenue / Client Receipt
  const incCoa = resolveCoaForCategory(tx.category, 'revenue', tx.coaId, coaList);
  const lines: VoucherLine[] = [
    { coaId: cashOrBankCoa.id, coaName: cashOrBankCoa.name, debit: total, credit: 0 },
    { coaId: incCoa.id, coaName: incCoa.name, debit: 0, credit: gstBreakdown.baseAmount },
  ];
  if (gstBreakdown.gstAmount > 0) {
    lines.push({
      coaId: gstOutCoa.id,
      coaName: gstOutCoa.name,
      debit: 0,
      credit: gstBreakdown.gstAmount,
    });
  }
  return lines;
}

export function computeTrialBalance(
  accounts: AccountHolder[],
  openingBalance: number,
  transactions: LedgerTransaction[],
  dateFrom?: string | null,
  dateTo?: string | null,
): {
  rows: TrialBalanceRow[];
  totalOpeningDebit: number;
  totalOpeningCredit: number;
  totalPeriodDebit: number;
  totalPeriodCredit: number;
  totalClosingDebit: number;
  totalClosingCredit: number;
  isBalanced: boolean;
} {
  const coaList = buildChartOfAccounts(accounts);
  const accum = new Map<
    string,
    {
      coa: ChartAccount;
      openDr: number;
      openCr: number;
      periodDr: number;
      periodCr: number;
    }
  >();

  for (const coa of coaList) {
    accum.set(coa.id, { coa, openDr: 0, openCr: 0, periodDr: 0, periodCr: 0 });
  }

  // Opening company cash/bank balance posts to Bank Account (Dr) and Capital & Opening Equity (Cr)
  if (openingBalance > 0) {
    const bankAcc = accum.get('coa-bank');
    const capAcc = accum.get('coa-capital');
    if (bankAcc) bankAcc.openDr += round2(openingBalance);
    if (capAcc) capAcc.openCr += round2(openingBalance);
  }

  for (const tx of transactions) {
    if (dateTo && tx.date > dateTo) continue;
    const isBeforeStart = Boolean(dateFrom && tx.date < dateFrom);
    const lines = deriveVoucherLines(tx, accounts);

    for (const line of lines) {
      let bucket = accum.get(line.coaId);
      if (!bucket) {
        const dynamicCoa: ChartAccount = {
          id: line.coaId,
          code: '9999',
          name: line.coaName,
          group: 'Expense',
          subGroup: 'Indirect Expenses',
          normalBalance: 'Dr',
        };
        bucket = { coa: dynamicCoa, openDr: 0, openCr: 0, periodDr: 0, periodCr: 0 };
        accum.set(line.coaId, bucket);
      }

      if (isBeforeStart) {
        bucket.openDr += line.debit;
        bucket.openCr += line.credit;
      } else {
        bucket.periodDr += line.debit;
        bucket.periodCr += line.credit;
      }
    }
  }

  const rows: TrialBalanceRow[] = [];
  let totalOpeningDebit = 0;
  let totalOpeningCredit = 0;
  let totalPeriodDebit = 0;
  let totalPeriodCredit = 0;
  let totalClosingDebit = 0;
  let totalClosingCredit = 0;

  for (const entry of accum.values()) {
    const openNet = round2(entry.openDr - entry.openCr);
    const openingDebit = openNet > 0 ? openNet : 0;
    const openingCredit = openNet < 0 ? Math.abs(openNet) : 0;

    const periodDebit = round2(entry.periodDr);
    const periodCredit = round2(entry.periodCr);

    const closingNet = round2(openNet + periodDebit - periodCredit);
    const closingDebit = closingNet > 0 ? closingNet : 0;
    const closingCredit = closingNet < 0 ? Math.abs(closingNet) : 0;

    if (
      openingDebit === 0 &&
      openingCredit === 0 &&
      periodDebit === 0 &&
      periodCredit === 0 &&
      closingDebit === 0 &&
      closingCredit === 0
    ) {
      continue;
    }

    rows.push({
      coaId: entry.coa.id,
      code: entry.coa.code,
      name: entry.coa.name,
      group: entry.coa.group,
      subGroup: entry.coa.subGroup,
      openingDebit,
      openingCredit,
      periodDebit,
      periodCredit,
      closingDebit,
      closingCredit,
    });

    totalOpeningDebit = round2(totalOpeningDebit + openingDebit);
    totalOpeningCredit = round2(totalOpeningCredit + openingCredit);
    totalPeriodDebit = round2(totalPeriodDebit + periodDebit);
    totalPeriodCredit = round2(totalPeriodCredit + periodCredit);
    totalClosingDebit = round2(totalClosingDebit + closingDebit);
    totalClosingCredit = round2(totalClosingCredit + closingCredit);
  }

  rows.sort((a, b) => a.code.localeCompare(b.code));

  return {
    rows,
    totalOpeningDebit,
    totalOpeningCredit,
    totalPeriodDebit,
    totalPeriodCredit,
    totalClosingDebit,
    totalClosingCredit,
    isBalanced: Math.abs(totalClosingDebit - totalClosingCredit) < 0.05,
  };
}

export function computeProfitAndLoss(
  accounts: AccountHolder[],
  transactions: LedgerTransaction[],
  dateFrom?: string | null,
  dateTo?: string | null,
): ProfitAndLossReport {
  const tb = computeTrialBalance(accounts, 0, transactions, dateFrom, dateTo);
  const directIncome: Array<{ name: string; amount: number }> = [];
  const indirectIncome: Array<{ name: string; amount: number }> = [];
  const directCosts: Array<{ name: string; amount: number }> = [];
  const indirectExpenses: Array<{ name: string; amount: number }> = [];

  for (const row of tb.rows) {
    if (row.group === 'Income') {
      const net = round2(row.periodCredit - row.periodDebit);
      if (Math.abs(net) < 0.01) continue;
      if (row.subGroup === 'Direct Income') {
        directIncome.push({ name: row.name, amount: net });
      } else {
        indirectIncome.push({ name: row.name, amount: net });
      }
    } else if (row.group === 'Expense') {
      const net = round2(row.periodDebit - row.periodCredit);
      if (Math.abs(net) < 0.01) continue;
      if (row.subGroup === 'Direct Costs') {
        directCosts.push({ name: row.name, amount: net });
      } else {
        indirectExpenses.push({ name: row.name, amount: net });
      }
    }
  }

  const totalDirectInc = round2(directIncome.reduce((s, r) => s + r.amount, 0));
  const totalIndirectInc = round2(indirectIncome.reduce((s, r) => s + r.amount, 0));
  const totalIncome = round2(totalDirectInc + totalIndirectInc);
  const totalDirectCosts = round2(directCosts.reduce((s, r) => s + r.amount, 0));
  const grossProfit = round2(totalDirectInc - totalDirectCosts);
  const totalIndirectExpenses = round2(indirectExpenses.reduce((s, r) => s + r.amount, 0));
  const netProfit = round2(totalIncome - totalDirectCosts - totalIndirectExpenses);

  return {
    directIncome,
    indirectIncome,
    totalIncome,
    directCosts,
    totalDirectCosts,
    grossProfit,
    indirectExpenses,
    totalIndirectExpenses,
    netProfit,
  };
}

export function computeBalanceSheet(
  accounts: AccountHolder[],
  openingBalance: number,
  transactions: LedgerTransaction[],
  dateTo?: string | null,
): BalanceSheetReport {
  const tb = computeTrialBalance(accounts, openingBalance, transactions, null, dateTo);
  const pnl = computeProfitAndLoss(accounts, transactions, null, dateTo);

  const assets: Array<{ name: string; subGroup: string; amount: number }> = [];
  const liabilities: Array<{ name: string; subGroup: string; amount: number }> = [];
  const capitalAndEarnings: Array<{ name: string; amount: number }> = [];

  for (const row of tb.rows) {
    const netDrMinusCr = round2(row.closingDebit - row.closingCredit);
    const netCrMinusDr = round2(row.closingCredit - row.closingDebit);

    if (row.subGroup === 'Member Balances') {
      if (netDrMinusCr > 0.009) {
        assets.push({
          name: `${row.name.replace('Member Ledger — ', 'Receivable from ')} (Dr)`,
          subGroup: 'Advances / Receivables from Members',
          amount: netDrMinusCr,
        });
      } else if (netCrMinusDr > 0.009) {
        liabilities.push({
          name: `${row.name.replace('Member Ledger — ', 'Payable to ')} (Cr)`,
          subGroup: 'Payables to Members',
          amount: netCrMinusDr,
        });
      }
      continue;
    }

    if (row.group === 'Asset') {
      if (netDrMinusCr >= 0) {
        assets.push({ name: row.name, subGroup: row.subGroup, amount: netDrMinusCr });
      } else {
        // E.g. Bank overdraft becomes a short-term liability
        liabilities.push({
          name: `${row.name} (Overdraft / Cr)`,
          subGroup: 'Bank Overdraft / Short-Term',
          amount: Math.abs(netDrMinusCr),
        });
      }
    } else if (row.group === 'Liability') {
      if (row.subGroup === 'Capital & Equity') {
        if (netCrMinusDr !== 0) {
          capitalAndEarnings.push({ name: row.name, amount: netCrMinusDr });
        }
      } else if (netCrMinusDr >= 0) {
        liabilities.push({ name: row.name, subGroup: row.subGroup, amount: netCrMinusDr });
      } else {
        // Excess input / debit balance on a tax or payable account sits on Asset side
        assets.push({
          name: `${row.name} (Prepaid / Dr)`,
          subGroup: 'Taxes & Advances',
          amount: Math.abs(netCrMinusDr),
        });
      }
    }
  }

  capitalAndEarnings.push({
    name: pnl.netProfit >= 0 ? 'Current Period Net Profit' : 'Current Period Net Loss',
    amount: pnl.netProfit,
  });

  const totalAssets = round2(assets.reduce((s, a) => s + a.amount, 0));
  const totalLiabilities = round2(liabilities.reduce((s, l) => s + l.amount, 0));
  const totalEquity = round2(capitalAndEarnings.reduce((s, c) => s + c.amount, 0));
  const totalLiabilitiesAndEquity = round2(totalLiabilities + totalEquity);

  return {
    assets,
    totalAssets,
    liabilities,
    capitalAndEarnings,
    totalLiabilitiesAndEquity,
    isBalanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) < 0.05,
  };
}

export function computeCashAndBankBook(
  kind: 'cash' | 'bank',
  accounts: AccountHolder[],
  openingBalance: number,
  transactions: LedgerTransaction[],
  dateFrom?: string | null,
  dateTo?: string | null,
): {
  openingBookBalance: number;
  closingBookBalance: number;
  clearedBalance: number;
  unclearedDelta: number;
  rows: CashBankBookRow[];
} {
  const targetCoaId = kind === 'cash' ? 'coa-cash' : 'coa-bank';
  const sorted = [...transactions].sort((a, b) =>
    a.date !== b.date ? a.date.localeCompare(b.date) : a.createdAt.localeCompare(b.createdAt),
  );

  let runningBalance = kind === 'bank' ? round2(openingBalance) : 0;
  let clearedBalance = runningBalance;
  const rows: CashBankBookRow[] = [];
  let openingCaptured = false;
  let openingBookBalance = runningBalance;

  for (const tx of sorted) {
    if (dateTo && tx.date > dateTo) continue;
    const lines = deriveVoucherLines(tx, accounts);
    const hit = lines.find((l) => l.coaId === targetCoaId);
    if (!hit) continue;

    const delta = round2(hit.debit - hit.credit);
    if (dateFrom && tx.date < dateFrom) {
      runningBalance = round2(runningBalance + delta);
      if (tx.reconciled || kind === 'cash') {
        clearedBalance = round2(clearedBalance + delta);
      }
      openingBookBalance = runningBalance;
      continue;
    }

    if (!openingCaptured) {
      openingBookBalance = runningBalance;
      openingCaptured = true;
    }

    runningBalance = round2(runningBalance + delta);
    const isCleared = kind === 'cash' ? true : Boolean(tx.reconciled);
    if (isCleared) {
      clearedBalance = round2(clearedBalance + delta);
    }

    const counterNames = lines
      .filter((l) => l.coaId !== targetCoaId)
      .map((l) => l.coaName.replace('Member Ledger — ', ''))
      .join(', ');

    rows.push({
      id: tx.id,
      date: tx.date,
      voucherNumber: tx.voucherNumber ?? tx.id.toUpperCase(),
      voucherType: inferVoucherType(tx),
      particulars: `${tx.payee} — ${tx.description}`,
      counterAccount: counterNames || tx.accountName,
      mode: tx.paymentMode,
      debit: round2(hit.debit),
      credit: round2(hit.credit),
      runningBalance,
      reconciled: isCleared,
    });
  }

  return {
    openingBookBalance,
    closingBookBalance: runningBalance,
    clearedBalance,
    unclearedDelta: round2(runningBalance - clearedBalance),
    rows,
  };
}

export function computeGstSummary(
  transactions: LedgerTransaction[],
  dateFrom?: string | null,
  dateTo?: string | null,
): GstSummaryReport {
  let outputTaxTotal = 0;
  let outputCgst = 0;
  let outputSgst = 0;
  let outputIgst = 0;
  let inputItcTotal = 0;
  let inputCgst = 0;
  let inputSgst = 0;
  let inputIgst = 0;
  let tdsTotal = 0;

  for (const tx of transactions) {
    if (dateFrom && tx.date < dateFrom) continue;
    if (dateTo && tx.date > dateTo) continue;

    if (typeof tx.tdsAmount === 'number' && tx.tdsAmount > 0) {
      tdsTotal = round2(tdsTotal + tx.tdsAmount);
    }

    const rate = tx.gstRate ?? 0;
    if (rate <= 0 && !tx.gstAmount) continue;

    const breakdown =
      typeof tx.gstAmount === 'number' && tx.gstAmount > 0
        ? {
            gstAmount: round2(tx.gstAmount),
            cgstAmount: round2(tx.cgstAmount ?? (tx.gstMode === 'igst' ? 0 : tx.gstAmount / 2)),
            sgstAmount: round2(
              tx.sgstAmount ??
                (tx.gstMode === 'igst' ? 0 : tx.gstAmount - round2(tx.gstAmount / 2)),
            ),
            igstAmount: round2(tx.igstAmount ?? (tx.gstMode === 'igst' ? tx.gstAmount : 0)),
          }
        : calculateGstBreakdown({
            amount: tx.amount,
            gstRate: rate,
            gstMode: tx.gstMode ?? 'cgst_sgst',
            isInclusive: true,
          });

    if (tx.type === 'revenue') {
      outputTaxTotal = round2(outputTaxTotal + breakdown.gstAmount);
      outputCgst = round2(outputCgst + breakdown.cgstAmount);
      outputSgst = round2(outputSgst + breakdown.sgstAmount);
      outputIgst = round2(outputIgst + breakdown.igstAmount);
    } else if (tx.type === 'expense' || tx.type === 'given') {
      inputItcTotal = round2(inputItcTotal + breakdown.gstAmount);
      inputCgst = round2(inputCgst + breakdown.cgstAmount);
      inputSgst = round2(inputSgst + breakdown.sgstAmount);
      inputIgst = round2(inputIgst + breakdown.igstAmount);
    }
  }

  return {
    outputTaxTotal,
    outputCgst,
    outputSgst,
    outputIgst,
    inputItcTotal,
    inputCgst,
    inputSgst,
    inputIgst,
    netGstPayable: round2(outputTaxTotal - inputItcTotal),
    tdsTotal,
  };
}
