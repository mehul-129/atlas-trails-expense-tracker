export type AccountRole = 'admin' | 'member';

export type PaymentMode = 'UPI' | 'NetBanking' | 'Cash' | 'Card / Other';

export const PAYMENT_MODES: PaymentMode[] = [
  'UPI',
  'NetBanking',
  'Cash',
  'Card / Other',
];

export const EXPENSE_CATEGORIES = [
  'Travel & Fleet',
  'Stay & Hotels',
  'Food & Catering',
  'Vendor Payment',
  'Permits & Tickets',
  'Marketing',
  'Office & Misc.',
] as const;

/**
 * Transaction kinds across the company accounting system:
 * - 'taken': Money taken by member from company -> increases member payable to company, reduces company cash balance
 * - 'given': Money given/returned or spent by member for company -> reduces member payable (or creates receivable from company)
 * - 'expense': Direct company expense paid from company account
 * - 'revenue': Company revenue / client trip booking inflow -> increases company cash & revenue
 */
export type LedgerEntryType = 'taken' | 'given' | 'expense' | 'revenue';

export interface AccountHolder {
  id: string;
  name: string;
  username: string;
  email: string;
  role: AccountRole;
  designation: string;
}

export interface LedgerTransaction {
  id: string;
  date: string; // YYYY-MM-DD
  type: LedgerEntryType;
  accountId: string; // 'nitin' | 'rahul' | 'ritika' | 'amit'
  accountName: string;
  category: string;
  payee: string; // Vendor / Payee / Source ("Where spent" or "Who paid")
  description: string; // Remarks / Notes
  amount: number; // positive INR
  paymentMode: PaymentMode;
  isAdjustment?: boolean;
  createdAt: string;
  createdBy: string;
}

export interface AccountLedgerSummary {
  account: AccountHolder;
  moneyTakenFromCompany: number;
  moneyGivenOrSpentForCompany: number;
  /**
   * netPosition = moneyTakenFromCompany - moneyGivenOrSpentForCompany
   * > 0 => Member owes money to company
   * < 0 => Company owes money to member (receivable from company)
   * = 0 => Settled
   */
  netAmount: number;
  status: 'owes_company' | 'receivable_from_company' | 'settled';
  statusLabel: string;
  transactionCount: number;
}

export interface CompanyCashSummary {
  openingBalance: number;
  totalRevenueInflow: number;
  totalMoneyAvailableInCompany: number;
  totalExpensesIncurred: number;
  totalReceivableFromMembers: number;
  totalPayableToMembers: number;
  netMemberPosition: number;
}

export interface PeriodSummaryPoint {
  label: string;
  revenue: number;
  cost: number;
  profit: number;
}

export interface PeriodMetrics {
  totalRevenue: number;
  totalCost: number;
  netProfit: number;
  series: PeriodSummaryPoint[];
}

export interface SalaryRevision {
  id: string;
  direction: 'increment' | 'decrement';
  deltaAmount: number; // signed (+5000 or -2000)
  previousSalary: number;
  newSalary: number;
  effectiveDate: string; // YYYY-MM-DD
  reason: string;
  createdAt: string;
  createdBy: string;
}

export interface SalaryRecord {
  id: string;
  employeeName: string;
  roleTitle: string;
  linkedAccountId?: string; // 'nitin' | 'rahul' | 'ritika' | 'amit' if one of the 4 holders
  initialSalary: number;
  currentSalary: number;
  isLocked: boolean;
  createdAt: string;
  revisions: SalaryRevision[];
}

export type ExcelTargetField =
  | 'date'
  | 'person'
  | 'type'
  | 'paymentMode'
  | 'payee'
  | 'category'
  | 'amount'
  | 'remarks';

export type ExcelColumnMapping = Record<ExcelTargetField, string>;

export interface MappedImportRow {
  rowNumber: number;
  rawDate: string;
  rawPerson: string;
  rawType: string;
  rawPaymentMode: string;
  rawPayee: string;
  rawCategory: string;
  rawAmount: string;
  rawRemarks: string;
  isValid: boolean;
  errors: string[];
  normalized?: {
    date: string;
    accountId: string;
    accountName: string;
    type: LedgerEntryType;
    paymentMode: PaymentMode;
    payee: string;
    category: string;
    amount: number;
    description: string;
  };
}
