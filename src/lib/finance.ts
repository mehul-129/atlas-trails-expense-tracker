import { computeCashAndBankBook } from './accountingEngine.ts';
import {
  PAYMENT_MODES,
  type AccountHolder,
  type AccountLedgerSummary,
  type CompanyCashSummary,
  type ExcelColumnMapping,
  type ExcelTargetField,
  type LedgerEntryType,
  type LedgerTransaction,
  type MappedImportRow,
  type PaymentMode,
  type PeriodMetrics,
  type PeriodSummaryPoint,
  type SalaryRecord,
} from './types.ts';

function isNonMemberJournalOrContra(tx: LedgerTransaction): boolean {
  if (tx.voucherType === 'Contra') return true;
  if (
    tx.voucherType === 'Journal' &&
    Array.isArray(tx.lines) &&
    tx.lines.length > 0 &&
    !tx.lines.some((l) => l.coaId.startsWith('coa-member-'))
  ) {
    return true;
  }
  return false;
}

/**
 * Formats numbers using Indian numbering commas (lakhs/crores) in INR.
 * Examples: 150000 -> "₹1,50,000", -12450 -> "-₹12,450"
 */
export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const isNegative = safe < 0;
  const abs = Math.abs(safe);
  const hasDecimals = Math.abs(abs - Math.round(abs)) > 0.001;

  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(abs);

  return `${isNegative ? '-' : ''}₹${formatted}`;
}

export function createEmptyPaymentModeMap(): Record<PaymentMode, number> {
  return {
    UPI: 0,
    NetBanking: 0,
    Cash: 0,
    'Card / Other': 0,
  };
}

/**
 * Computes Receivables & Payables summary for each account holder:
 * - Money Taken from Company
 * - Money Given / Spent for Company
 * - Net Balance Status:
 *   taken > given => owes_company ("Owes to Company")
 *   given > taken => receivable_from_company ("Receivable from Company")
 */
export function computeAccountLedgerSummaries(
  accounts: AccountHolder[],
  transactions: LedgerTransaction[],
): AccountLedgerSummary[] {
  const map = new Map<
    string,
    { account: AccountHolder; taken: number; given: number; count: number }
  >();

  for (const acc of accounts) {
    map.set(acc.id, { account: acc, taken: 0, given: 0, count: 0 });
  }

  for (const tx of transactions) {
    if (isNonMemberJournalOrContra(tx)) continue;
    const entry = map.get(tx.accountId);
    if (!entry) continue;
    if (tx.type === 'taken') {
      entry.taken += tx.amount;
      entry.count += 1;
    } else if (tx.type === 'given') {
      entry.given += tx.amount;
      entry.count += 1;
    } else if (tx.type === 'expense') {
      entry.count += 1;
    }
  }

  const results: AccountLedgerSummary[] = [];
  for (const item of map.values()) {
    const taken = Math.round(item.taken * 100) / 100;
    const given = Math.round(item.given * 100) / 100;
    const diff = Math.round((taken - given) * 100) / 100;

    if (diff > 0.009) {
      results.push({
        account: item.account,
        moneyTakenFromCompany: taken,
        moneyGivenOrSpentForCompany: given,
        netAmount: diff,
        status: 'owes_company',
        statusLabel: 'Owes to Company',
        transactionCount: item.count,
      });
    } else if (diff < -0.009) {
      results.push({
        account: item.account,
        moneyTakenFromCompany: taken,
        moneyGivenOrSpentForCompany: given,
        netAmount: Math.abs(diff),
        status: 'receivable_from_company',
        statusLabel: 'Receivable from Company',
        transactionCount: item.count,
      });
    } else {
      results.push({
        account: item.account,
        moneyTakenFromCompany: taken,
        moneyGivenOrSpentForCompany: given,
        netAmount: 0,
        status: 'settled',
        statusLabel: 'Settled',
        transactionCount: item.count,
      });
    }
  }
  return results;
}

export function computeCompanyCashSummary(
  openingBalance: number,
  accounts: AccountHolder[],
  transactions: LedgerTransaction[],
  salaries: SalaryRecord[],
): CompanyCashSummary {
  let totalRevenueInflow = 0;
  let totalTaken = 0;
  let totalExpensesIncurred = 0;
  let directCompanyExpenses = 0;

  for (const tx of transactions) {
    if (tx.voucherType === 'Contra') continue;
    if (tx.voucherType === 'Journal' && Array.isArray(tx.lines) && tx.lines.length > 0) {
      // Custom multi-line JVs reflect expenses/revenue via Trial Balance; only member-linked adjustments affect member totals
      continue;
    }
    if (tx.type === 'revenue') {
      totalRevenueInflow += tx.amount;
    } else if (tx.type === 'taken') {
      totalTaken += tx.amount;
    } else if (tx.type === 'given') {
      totalExpensesIncurred += tx.amount;
    } else if (tx.type === 'expense') {
      totalExpensesIncurred += tx.amount;
      directCompanyExpenses += tx.amount;
    }
  }

  const monthlyPayroll = salaries.reduce((sum, s) => sum + (s.currentSalary || 0), 0);
  const accountSummaries = computeAccountLedgerSummaries(accounts, transactions);

  let totalReceivableFromMembers = 0;
  let totalPayableToMembers = 0;
  for (const s of accountSummaries) {
    if (s.status === 'owes_company') {
      totalReceivableFromMembers += s.netAmount;
    } else if (s.status === 'receivable_from_company') {
      totalPayableToMembers += s.netAmount;
    }
  }

  const bankBook = computeCashAndBankBook('bank', accounts, openingBalance, transactions);
  const cashBook = computeCashAndBankBook('cash', accounts, openingBalance, transactions);

  const totalMoneyAvailableInCompany =
    Math.round(
      (openingBalance + totalRevenueInflow - totalTaken - directCompanyExpenses - monthlyPayroll) *
        100,
    ) / 100;

  return {
    openingBalance,
    totalRevenueInflow: Math.round(totalRevenueInflow * 100) / 100,
    totalMoneyAvailableInCompany,
    totalExpensesIncurred: Math.round(totalExpensesIncurred * 100) / 100,
    totalReceivableFromMembers: Math.round(totalReceivableFromMembers * 100) / 100,
    totalPayableToMembers: Math.round(totalPayableToMembers * 100) / 100,
    netMemberPosition:
      Math.round((totalReceivableFromMembers - totalPayableToMembers) * 100) / 100,
    bankBookBalance: bankBook.closingBookBalance,
    cashInHandBalance: cashBook.closingBookBalance,
  };
}

function getMonthKey(dateStr: string): string {
  return dateStr.slice(0, 7); // YYYY-MM
}

function getQuarterWindow(refDate: Date): { start: string; end: string; months: string[] } {
  const year = refDate.getUTCFullYear();
  const month = refDate.getUTCMonth(); // 0..11
  const qStartMonth = Math.floor(month / 3) * 3;
  const startMonthStr = String(qStartMonth + 1).padStart(2, '0');
  const endMonth = qStartMonth + 2;
  const endDay = new Date(Date.UTC(year, endMonth + 1, 0)).getUTCDate();
  const endMonthStr = String(endMonth + 1).padStart(2, '0');

  const months = [0, 1, 2].map(
    (offset) => `${year}-${String(qStartMonth + offset + 1).padStart(2, '0')}`,
  );

  return {
    start: `${year}-${startMonthStr}-01`,
    end: `${year}-${endMonthStr}-${String(endDay).padStart(2, '0')}`,
    months,
  };
}

export function computePeriodMetrics(
  transactions: LedgerTransaction[],
  period: 'month' | 'quarter',
  referenceDateIso = '2026-12-13',
): PeriodMetrics {
  const refDate = new Date(`${referenceDateIso}T00:00:00Z`);
  const refMonth = referenceDateIso.slice(0, 7);

  if (period === 'month') {
    // Weekly buckets (W1..W4+) within current month
    const buckets: { label: string; minDay: number; maxDay: number; revenue: number; cost: number }[] = [
      { label: 'Week 1 (1–7)', minDay: 1, maxDay: 7, revenue: 0, cost: 0 },
      { label: 'Week 2 (8–14)', minDay: 8, maxDay: 14, revenue: 0, cost: 0 },
      { label: 'Week 3 (15–21)', minDay: 15, maxDay: 21, revenue: 0, cost: 0 },
      { label: 'Week 4 (22–31)', minDay: 22, maxDay: 31, revenue: 0, cost: 0 },
    ];

    let totalRevenue = 0;
    let totalCost = 0;

    for (const tx of transactions) {
      if (isNonMemberJournalOrContra(tx)) continue;
      if (getMonthKey(tx.date) !== refMonth) continue;
      const day = Number(tx.date.slice(8, 10));
      const bucket = buckets.find((b) => day >= b.minDay && day <= b.maxDay) ?? buckets[3];

      if (tx.type === 'revenue') {
        totalRevenue += tx.amount;
        bucket.revenue += tx.amount;
      } else if (tx.type === 'given' || tx.type === 'expense') {
        totalCost += tx.amount;
        bucket.cost += tx.amount;
      }
    }

    const series: PeriodSummaryPoint[] = buckets.map((b) => ({
      label: b.label,
      revenue: Math.round(b.revenue * 100) / 100,
      cost: Math.round(b.cost * 100) / 100,
      profit: Math.round((b.revenue - b.cost) * 100) / 100,
    }));

    return {
      totalRevenue: Math.round(totalRevenue * 100) / 100,
      totalCost: Math.round(totalCost * 100) / 100,
      netProfit: Math.round((totalRevenue - totalCost) * 100) / 100,
      series,
    };
  }

  // Quarter view (3 months in the current quarter)
  const { start, end, months } = getQuarterWindow(refDate);
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthBuckets = months.map((ym) => {
    const mIdx = Number(ym.slice(5, 7)) - 1;
    return {
      ym,
      label: `${monthNames[mIdx] ?? ym} ${ym.slice(0, 4)}`,
      revenue: 0,
      cost: 0,
    };
  });

  let totalRevenue = 0;
  let totalCost = 0;

  for (const tx of transactions) {
    if (isNonMemberJournalOrContra(tx)) continue;
    if (tx.date < start || tx.date > end) continue;
    const ym = getMonthKey(tx.date);
    const bucket = monthBuckets.find((b) => b.ym === ym);
    if (!bucket) continue;

    if (tx.type === 'revenue') {
      totalRevenue += tx.amount;
      bucket.revenue += tx.amount;
    } else if (tx.type === 'given' || tx.type === 'expense') {
      totalCost += tx.amount;
      bucket.cost += tx.amount;
    }
  }

  return {
    totalRevenue: Math.round(totalRevenue * 100) / 100,
    totalCost: Math.round(totalCost * 100) / 100,
    netProfit: Math.round((totalRevenue - totalCost) * 100) / 100,
    series: monthBuckets.map((b) => ({
      label: b.label,
      revenue: Math.round(b.revenue * 100) / 100,
      cost: Math.round(b.cost * 100) / 100,
      profit: Math.round((b.revenue - b.cost) * 100) / 100,
    })),
  };
}

export function computePaymentModeSpend(transactions: LedgerTransaction[]): Record<PaymentMode, number> {
  const totals = createEmptyPaymentModeMap();
  for (const tx of transactions) {
    if (isNonMemberJournalOrContra(tx)) continue;
    if (tx.type === 'given' || tx.type === 'expense') {
      totals[tx.paymentMode] = (totals[tx.paymentMode] ?? 0) + tx.amount;
    }
  }
  return totals;
}

export function computeCurrentSalary(initialSalary: number, revisions: { deltaAmount: number }[]): number {
  const delta = revisions.reduce((sum, r) => sum + r.deltaAmount, 0);
  return Math.max(0, Math.round((initialSalary + delta) * 100) / 100);
}

export function normalizePaymentMode(raw: string): PaymentMode | null {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!cleaned) return null;
  if (cleaned === 'upi' || cleaned === 'gpay' || cleaned === 'phonepe' || cleaned === 'paytm') return 'UPI';
  if (
    cleaned === 'netbanking' ||
    cleaned === 'net banking' ||
    cleaned === 'neft' ||
    cleaned === 'imps' ||
    cleaned === 'rtgs' ||
    cleaned === 'bank'
  ) {
    return 'NetBanking';
  }
  if (cleaned === 'cash') return 'Cash';
  if (
    cleaned === 'card / other' ||
    cleaned === 'card' ||
    cleaned === 'credit card' ||
    cleaned === 'debit card' ||
    cleaned === 'credit/debit card' ||
    cleaned === 'other'
  ) {
    return 'Card / Other';
  }
  const exact = PAYMENT_MODES.find((m) => m.toLowerCase() === cleaned);
  return exact ?? null;
}

export function normalizeExcelDate(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 90000) {
    const utcDays = Math.floor(raw - 25569);
    const date = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString().slice(0, 10);
    }
  }

  const str = String(raw).trim();
  if (!str) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const parsed = new Date(`${str}T00:00:00Z`);
    return Number.isNaN(parsed.getTime()) ? null : str;
  }

  const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3];
    const iso = `${year}-${month}-${day}`;
    const parsed = new Date(`${iso}T00:00:00Z`);
    if (
      !Number.isNaN(parsed.getTime()) &&
      parsed.getUTCMonth() + 1 === Number(month) &&
      parsed.getUTCDate() === Number(day)
    ) {
      return iso;
    }
    return null;
  }

  const fallback = new Date(str);
  if (!Number.isNaN(fallback.getTime())) {
    return fallback.toISOString().slice(0, 10);
  }
  return null;
}

export function normalizeLedgerEntryType(raw: string): LedgerEntryType | null {
  const cleaned = raw.trim().toLowerCase();
  if (
    cleaned === 'taken' ||
    cleaned === 'money taken' ||
    cleaned === 'company given' ||
    cleaned === 'advance' ||
    cleaned === 'fund'
  ) {
    return 'taken';
  }
  if (
    cleaned === 'given' ||
    cleaned === 'spent' ||
    cleaned === 'money given' ||
    cleaned === 'returned' ||
    cleaned === 'spent for company'
  ) {
    return 'given';
  }
  if (cleaned === 'expense' || cleaned === 'expenses' || cleaned === 'cost') {
    return 'expense';
  }
  if (cleaned === 'revenue' || cleaned === 'income' || cleaned === 'inflow' || cleaned === 'booking') {
    return 'revenue';
  }
  return null;
}

export function parseCurrencyAmount(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) / 100 : null;
  }
  const str = String(raw ?? '')
    .replace(/[₹,\s]/g, '')
    .trim();
  if (!str) return null;
  const num = Number(str);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 100) / 100;
}

const FIELD_SYNONYMS: Record<ExcelTargetField, string[]> = {
  date: ['date', 'txn date', 'transaction date', 'dt'],
  person: ['person', 'member', 'account', 'account holder', 'name', 'staff', 'logged by'],
  type: ['type', 'transaction type', 'kind', 'entry type', 'flow'],
  paymentMode: ['payment mode', 'payment_mode', 'mode', 'method', 'via', 'channel'],
  payee: ['payee', 'where spent', 'payee/where spent', 'vendor', 'paid to', 'merchant', 'to whom'],
  category: ['category', 'head', 'expense category', 'purpose', 'trip'],
  amount: ['amount', 'inr', 'rs', 'value', 'total', 'rupees'],
  remarks: ['remarks', 'notes', 'description', 'memo', 'particulars', 'details'],
};

export function guessColumnMapping(headers: string[]): ExcelColumnMapping {
  const findBest = (field: ExcelTargetField): string => {
    const synonyms = FIELD_SYNONYMS[field];
    for (const syn of synonyms) {
      const exact = headers.find((h) => h.trim().toLowerCase() === syn);
      if (exact) return exact;
    }
    for (const syn of synonyms) {
      const partial = headers.find((h) => h.trim().toLowerCase().includes(syn));
      if (partial) return partial;
    }
    return '';
  };

  return {
    date: findBest('date'),
    person: findBest('person'),
    type: findBest('type'),
    paymentMode: findBest('paymentMode'),
    payee: findBest('payee'),
    category: findBest('category'),
    amount: findBest('amount'),
    remarks: findBest('remarks'),
  };
}

export function mapAndValidateExcelRows(
  rawRows: Record<string, unknown>[],
  mapping: ExcelColumnMapping,
  accounts: AccountHolder[],
): MappedImportRow[] {
  return rawRows.map((row, index) => {
    const rowNumber = index + 2;
    const rawDateVal = mapping.date ? row[mapping.date] : undefined;
    const rawPersonVal = mapping.person ? row[mapping.person] : undefined;
    const rawTypeVal = mapping.type ? row[mapping.type] : undefined;
    const rawModeVal = mapping.paymentMode ? row[mapping.paymentMode] : undefined;
    const rawPayeeVal = mapping.payee ? row[mapping.payee] : undefined;
    const rawCategoryVal = mapping.category ? row[mapping.category] : undefined;
    const rawAmountVal = mapping.amount ? row[mapping.amount] : undefined;
    const rawRemarksVal = mapping.remarks ? row[mapping.remarks] : undefined;

    const rawDate = rawDateVal !== undefined && rawDateVal !== null ? String(rawDateVal).trim() : '';
    const rawPerson = rawPersonVal !== undefined && rawPersonVal !== null ? String(rawPersonVal).trim() : '';
    const rawType = rawTypeVal !== undefined && rawTypeVal !== null ? String(rawTypeVal).trim() : '';
    const rawPaymentMode = rawModeVal !== undefined && rawModeVal !== null ? String(rawModeVal).trim() : '';
    const rawPayee = rawPayeeVal !== undefined && rawPayeeVal !== null ? String(rawPayeeVal).trim() : '';
    const rawCategory =
      rawCategoryVal !== undefined && rawCategoryVal !== null ? String(rawCategoryVal).trim() : '';
    const rawAmount = rawAmountVal !== undefined && rawAmountVal !== null ? String(rawAmountVal).trim() : '';
    const rawRemarks =
      rawRemarksVal !== undefined && rawRemarksVal !== null ? String(rawRemarksVal).trim() : '';

    const errors: string[] = [];

    const normalizedDate = normalizeExcelDate(rawDateVal);
    if (!normalizedDate) {
      errors.push('Invalid or missing Date');
    }

    const personLower = rawPerson.toLowerCase();
    const matchedAccount = accounts.find(
      (a) =>
        a.name.toLowerCase() === personLower ||
        a.username.toLowerCase() === personLower ||
        a.email.toLowerCase() === personLower,
    );
    if (!matchedAccount) {
      const allowedNames = accounts.map((a) => a.name).join(', ');
      errors.push(`Person must match an account (${allowedNames}; got "${rawPerson || 'empty'}")`);
    }

    const normalizedType = normalizeLedgerEntryType(rawType);
    if (!normalizedType) {
      errors.push('Type must be Taken, Given, Expense, or Revenue');
    }

    const normalizedMode = normalizePaymentMode(rawPaymentMode);
    if (!normalizedMode) {
      errors.push('Mode must be UPI, NetBanking, Cash, or Card / Other');
    }

    const normalizedAmount = parseCurrencyAmount(rawAmountVal);
    if (!normalizedAmount) {
      errors.push('Amount must be greater than ₹0');
    }

    const payee = rawPayee || rawRemarks || 'General Vendor';
    const category =
      rawCategory ||
      (normalizedType === 'revenue'
        ? 'Trip Bookings'
        : normalizedType === 'taken'
          ? 'Company Float'
          : 'Office & Misc.');
    const description = rawRemarks || payee;

    const isValid = errors.length === 0;

    return {
      rowNumber,
      rawDate: normalizedDate ?? rawDate,
      rawPerson,
      rawType,
      rawPaymentMode,
      rawPayee: payee,
      rawCategory: category,
      rawAmount,
      rawRemarks: description,
      isValid,
      errors,
      normalized:
        isValid &&
        normalizedDate &&
        matchedAccount &&
        normalizedType &&
        normalizedMode &&
        normalizedAmount
          ? {
              date: normalizedDate,
              accountId: matchedAccount.id,
              accountName: matchedAccount.name,
              type: normalizedType,
              paymentMode: normalizedMode,
              payee,
              category,
              amount: normalizedAmount,
              description,
            }
          : undefined,
    };
  });
}
