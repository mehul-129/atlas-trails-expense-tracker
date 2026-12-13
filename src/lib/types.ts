export type AccountRole = 'admin' | 'member';

export type PaymentMode = 'UPI' | 'NetBanking' | 'Cash' | 'Card / Other';

export const PAYMENT_MODES: PaymentMode[] = [
  'UPI',
  'NetBanking',
  'Cash',
  'Card / Other',
];

export const EXPENSE_CATEGORIES = [
  'Travel & Transport',
  'Hotel & Stay',
  'Vendor / Guide Payments',
  'Food & Catering',
  'Permits & Tickets',
  'Marketing',
  'Office & Admin',
  'Salaries & Wages',
  'Travel & Fleet',
  'Stay & Hotels',
  'Vendor Payment',
  'Office & Misc.',
] as const;

export type FinancialYearId = 'FY2026-27' | 'FY2025-26' | 'ALL';

export type ChartAccountGroup = 'Asset' | 'Liability' | 'Income' | 'Expense';

export interface ChartAccount {
  id: string;
  code: string;
  name: string;
  group: ChartAccountGroup;
  subGroup: string;
  normalBalance: 'Dr' | 'Cr';
  linkedMemberId?: string;
}

export type VoucherType = 'Payment' | 'Receipt' | 'Journal' | 'Contra';

export interface VoucherLine {
  coaId: string;
  coaName: string;
  debit: number;
  credit: number;
}

export type GstRate = 0 | 5 | 12 | 18;
export type GstMode = 'cgst_sgst' | 'igst';

/**
 * Transaction kinds across the company accounting system:
 * - 'taken': Money taken by member from company -> increases member receivable (Dr Member, Cr Bank/Cash)
 * - 'given': Money given/returned or spent by member for company -> credits member (Dr Expense/Bank, Cr Member)
 * - 'expense': Direct company expense paid from company account (Dr Expense + ITC, Cr Bank/Cash)
 * - 'revenue': Company revenue / client trip booking inflow (Dr Bank/Cash, Cr Income + Output GST)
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
  accountId: string;
  accountName: string;
  category: string;
  payee: string; // Party / Vendor / Source
  description: string; // Narration / Remarks
  amount: number; // Total Invoice Value (positive INR)
  paymentMode: PaymentMode;
  isAdjustment?: boolean;
  createdAt: string;
  createdBy: string;
  // Double-entry Voucher fields
  voucherNumber?: string; // e.g. AT/26-27/PMT-001
  voucherType?: VoucherType;
  coaId?: string;
  coaName?: string;
  contraDirection?: 'bank_to_cash' | 'cash_to_bank';
  lines?: VoucherLine[];
  // GST, TDS & Invoice fields
  gstRate?: GstRate;
  gstMode?: GstMode;
  baseAmount?: number;
  gstAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  tdsRate?: number;
  tdsAmount?: number;
  invoiceNumber?: string;
  partyGstin?: string;
  billAttachmentName?: string;
  billAttachmentDataUrl?: string;
  // Bank Reconciliation (BRS)
  reconciled?: boolean;
  reconciledDate?: string;
}

export type BillSettlementStatus = 'Paid' | 'Partially Paid' | 'Overdue' | 'Unpaid';

export interface BillRecord {
  id: string;
  kind: 'vendor_bill' | 'client_invoice';
  date: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  partyName: string;
  partyGstin?: string;
  invoiceNumber: string;
  category: string;
  baseAmount: number;
  gstRate: GstRate;
  gstAmount: number;
  totalAmount: number;
  paidAmount: number;
  status: BillSettlementStatus;
  notes?: string;
  attachmentName?: string;
  attachmentDataUrl?: string;
  createdAt: string;
  createdBy: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  action: string;
  details: string;
  reference?: string;
}

export interface AccountLedgerSummary {
  account: AccountHolder;
  moneyTakenFromCompany: number;
  moneyGivenOrSpentForCompany: number;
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
  bankBookBalance?: number;
  cashInHandBalance?: number;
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
  deltaAmount: number;
  previousSalary: number;
  newSalary: number;
  effectiveDate: string;
  reason: string;
  createdAt: string;
  createdBy: string;
}

export interface SalaryRecord {
  id: string;
  employeeName: string;
  roleTitle: string;
  linkedAccountId?: string;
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

export interface TrialBalanceRow {
  coaId: string;
  code: string;
  name: string;
  group: ChartAccountGroup;
  subGroup: string;
  openingDebit: number;
  openingCredit: number;
  periodDebit: number;
  periodCredit: number;
  closingDebit: number;
  closingCredit: number;
}

export interface ProfitAndLossReport {
  directIncome: Array<{ name: string; amount: number }>;
  indirectIncome: Array<{ name: string; amount: number }>;
  totalIncome: number;
  directCosts: Array<{ name: string; amount: number }>;
  totalDirectCosts: number;
  grossProfit: number;
  indirectExpenses: Array<{ name: string; amount: number }>;
  totalIndirectExpenses: number;
  netProfit: number;
}

export interface BalanceSheetReport {
  assets: Array<{ name: string; subGroup: string; amount: number }>;
  totalAssets: number;
  liabilities: Array<{ name: string; subGroup: string; amount: number }>;
  capitalAndEarnings: Array<{ name: string; amount: number }>;
  totalLiabilitiesAndEquity: number;
  isBalanced: boolean;
}

export interface CashBankBookRow {
  id: string;
  date: string;
  voucherNumber: string;
  voucherType: VoucherType;
  particulars: string;
  counterAccount: string;
  mode: PaymentMode;
  debit: number; // Receipt / Inflow
  credit: number; // Payment / Outflow
  runningBalance: number;
  reconciled: boolean;
}

export interface GstSummaryReport {
  outputTaxTotal: number;
  outputCgst: number;
  outputSgst: number;
  outputIgst: number;
  inputItcTotal: number;
  inputCgst: number;
  inputSgst: number;
  inputIgst: number;
  netGstPayable: number; // Output - ITC (>0 payable, <0 excess ITC credit)
  tdsTotal: number;
}
