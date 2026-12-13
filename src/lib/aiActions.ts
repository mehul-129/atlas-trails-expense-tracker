import {
  calculateGstBreakdown,
  deriveVoucherLines,
  generateVoucherNumber,
  inferVoucherType,
  resolveCoaForCategory,
} from './accountingEngine.ts';
import { computeCurrentSalary } from './finance.ts';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_MODES,
  type AccountHolder,
  type GstMode,
  type GstRate,
  type LedgerEntryType,
  type LedgerTransaction,
  type PaymentMode,
  type SalaryRecord,
  type SalaryRevision,
  type VoucherType,
} from './types.ts';

function shortUuid(): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}

export type AiAction =
  | {
      kind: 'create_account';
      name: string;
      designation: string;
      email?: string;
      role?: 'admin' | 'member';
      initialSalary?: number;
    }
  | {
      kind: 'create_transaction';
      date: string;
      accountName: string;
      type: LedgerEntryType;
      category: string;
      payee: string;
      amount: number;
      paymentMode: PaymentMode;
      description: string;
      isAdjustment?: boolean;
      voucherType?: VoucherType;
      contraDirection?: 'bank_to_cash' | 'cash_to_bank';
      gstRate?: GstRate;
      gstMode?: GstMode;
      invoiceNumber?: string;
    }
  | {
      kind: 'delete_transaction';
      transactionId: string;
      reason: string;
    }
  | {
      kind: 'update_opening_balance';
      openingBalance: number;
    }
  | {
      kind: 'create_salary';
      employeeName: string;
      roleTitle: string;
      initialSalary: number;
    }
  | {
      kind: 'revise_salary';
      employeeName: string;
      direction: 'increment' | 'decrement';
      amount: number;
      effectiveDate: string;
      reason: string;
    };

export interface AtlasStoreSnapshot {
  accounts: AccountHolder[];
  openingBalance: number;
  transactions: LedgerTransaction[];
  salaries: SalaryRecord[];
  lockedMonths?: string[];
}

export interface AppliedAiActionResult {
  kind: AiAction['kind'];
  summary: string;
}

export interface ApplyAiActionsResult {
  nextStore: AtlasStoreSnapshot;
  applied: AppliedAiActionResult[];
  warnings: string[];
}

export function normalizePaymentModeLoose(raw: unknown): PaymentMode {
  const val = String(raw ?? '').trim().toLowerCase();
  if (!val) return 'UPI';
  if (
    val.includes('upi') ||
    val.includes('gpay') ||
    val.includes('google pay') ||
    val.includes('phonepe') ||
    val.includes('paytm') ||
    val.includes('bhim')
  ) {
    return 'UPI';
  }
  if (
    val.includes('net') ||
    val.includes('neft') ||
    val.includes('rtgs') ||
    val.includes('imps') ||
    val.includes('bank') ||
    val.includes('transfer') ||
    val.includes('hdfc') ||
    val.includes('icici') ||
    val.includes('sbi')
  ) {
    return 'NetBanking';
  }
  if (val.includes('cash') || val.includes('petty')) {
    return 'Cash';
  }
  if (val.includes('card') || val.includes('visa') || val.includes('master')) {
    return 'Card / Other';
  }
  const exact = PAYMENT_MODES.find((m) => m.toLowerCase() === val);
  return exact ?? 'Card / Other';
}

export function normalizeCategoryLoose(raw: unknown, type: LedgerEntryType): string {
  const val = String(raw ?? '').trim();
  if (!val) {
    if (type === 'revenue') return 'Tour Packages Revenue';
    if (type === 'taken') return 'Company Float';
    return 'Office & Admin';
  }
  const matched = EXPENSE_CATEGORIES.find((c) => c.toLowerCase() === val.toLowerCase());
  return matched ?? val.slice(0, 80);
}

export function normalizeIsoDateLoose(raw: unknown, fallbackDate: string): string {
  const s = String(raw ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return fallbackDate;
}

function findAccountFuzzy(accounts: AccountHolder[], query: string): AccountHolder | undefined {
  const q = query.trim().toLowerCase();
  if (!q) return undefined;
  return (
    accounts.find((a) => a.id.toLowerCase() === q) ??
    accounts.find((a) => a.name.toLowerCase() === q) ??
    accounts.find((a) => a.username.toLowerCase() === q) ??
    accounts.find((a) => a.name.toLowerCase().includes(q) || q.includes(a.name.toLowerCase()))
  );
}

export function applyAiActions(
  current: AtlasStoreSnapshot,
  actions: AiAction[],
  actor: AccountHolder,
  todayIso: string,
): ApplyAiActionsResult {
  let accounts = [...current.accounts];
  let openingBalance = current.openingBalance;
  let transactions = [...current.transactions];
  let salaries = [...current.salaries];
  const lockedMonths = new Set(current.lockedMonths ?? []);

  const applied: AppliedAiActionResult[] = [];
  const warnings: string[] = [];

  for (const action of actions) {
    if (action.kind === 'create_account') {
      const name = String(action.name ?? '').trim().slice(0, 60);
      if (name.length < 2) {
        warnings.push('Skipped creating account: name must be at least 2 characters.');
        continue;
      }
      const existing = findAccountFuzzy(accounts, name);
      if (existing && existing.name.toLowerCase() === name.toLowerCase()) {
        warnings.push(`Account for "${existing.name}" already exists.`);
        continue;
      }

      const baseSlug =
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || `member-${shortUuid().slice(0, 4)}`;
      let id = baseSlug;
      let suffix = 2;
      while (accounts.some((a) => a.id === id)) {
        id = `${baseSlug}-${suffix}`;
        suffix += 1;
      }

      const designation = String(action.designation ?? '').trim().slice(0, 80) || 'Account Holder';
      const role = action.role === 'admin' ? 'admin' : 'member';
      const emailCandidate = String(action.email ?? '').trim().slice(0, 100);
      const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailCandidate)
        ? emailCandidate
        : `${id}@atlastrails.in`;
      const initialSalaryRaw = Number(action.initialSalary ?? 0);
      const initialSalary =
        Number.isFinite(initialSalaryRaw) && initialSalaryRaw >= 0
          ? Math.round(initialSalaryRaw * 100) / 100
          : 0;

      const newAccount: AccountHolder = {
        id,
        name,
        username: id,
        email,
        role,
        designation,
      };
      const newSalary: SalaryRecord = {
        id: `sal-${id}`,
        employeeName: name,
        roleTitle: `${designation} (${role === 'admin' ? 'Admin' : 'Account Holder'})`,
        linkedAccountId: id,
        initialSalary,
        currentSalary: initialSalary,
        isLocked: true,
        createdAt: new Date().toISOString(),
        revisions: [],
      };

      accounts = [...accounts, newAccount];
      salaries = [...salaries, newSalary];
      applied.push({
        kind: 'create_account',
        summary: `Created ${role === 'admin' ? 'Admin' : 'Account Holder'} account for ${name} (${designation}) with ₹${initialSalary.toLocaleString('en-IN')} salary`,
      });
      continue;
    }

    if (action.kind === 'create_transaction') {
      const amount = Number(action.amount);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
        warnings.push(`Skipped entry for "${action.payee || 'Unknown'}": invalid amount.`);
        continue;
      }
      const date = normalizeIsoDateLoose(action.date, todayIso);
      if (lockedMonths.has(date.slice(0, 7))) {
        warnings.push(`Skipped entry for "${action.payee || date}": month ${date.slice(0, 7)} is locked.`);
        continue;
      }

      const validTypes: LedgerEntryType[] = ['taken', 'given', 'expense', 'revenue'];
      const type: LedgerEntryType = validTypes.includes(action.type) ? action.type : 'given';
      const targetAccount =
        findAccountFuzzy(accounts, action.accountName ?? '') ??
        accounts.find((a) => a.id === actor.id) ??
        accounts[0];
      if (!targetAccount) {
        warnings.push('Skipped entry: no company account found.');
        continue;
      }

      const paymentMode = normalizePaymentModeLoose(action.paymentMode);
      const category = normalizeCategoryLoose(action.category, type);
      const payee =
        String(action.payee ?? '').trim().slice(0, 120) ||
        (type === 'taken' ? 'Atlas Trails Company Account' : 'General Vendor');
      const description =
        String(action.description ?? '').trim().slice(0, 240) || `${category} (${payee})`;

      const gstRate: GstRate =
        action.gstRate === 5 || action.gstRate === 12 || action.gstRate === 18
          ? action.gstRate
          : 0;
      const gstMode: GstMode = action.gstMode === 'igst' ? 'igst' : 'cgst_sgst';
      const gstSplit = calculateGstBreakdown({
        amount: Math.round(amount * 100) / 100,
        gstRate,
        gstMode,
        isInclusive: true,
      });

      const voucherType = inferVoucherType({
        type,
        voucherType: action.voucherType,
        contraDirection: action.contraDirection,
      });
      const voucherNumber = generateVoucherNumber(voucherType, transactions, date);
      const coa = resolveCoaForCategory(category, type);

      const baseTx: LedgerTransaction = {
        id: `tx-${shortUuid()}`,
        date,
        type,
        voucherType,
        voucherNumber,
        coaId: coa.id,
        coaName: coa.name,
        contraDirection: action.contraDirection,
        accountId: targetAccount.id,
        accountName: targetAccount.name,
        category,
        payee,
        description,
        amount: gstSplit.totalAmount,
        baseAmount: gstSplit.baseAmount,
        gstRate: gstSplit.gstRate,
        gstMode: gstSplit.gstMode,
        gstAmount: gstSplit.gstAmount,
        cgstAmount: gstSplit.cgstAmount,
        sgstAmount: gstSplit.sgstAmount,
        igstAmount: gstSplit.igstAmount,
        invoiceNumber: action.invoiceNumber?.trim().slice(0, 60) || undefined,
        paymentMode,
        isAdjustment: Boolean(action.isAdjustment),
        reconciled: paymentMode === 'Cash',
        createdAt: new Date().toISOString(),
        createdBy: actor.id,
      };
      baseTx.lines = deriveVoucherLines(baseTx, accounts);

      transactions = [baseTx, ...transactions];
      applied.push({
        kind: 'create_transaction',
        summary: `[${voucherNumber}] Logged ${voucherType} ₹${baseTx.amount.toLocaleString('en-IN')} (${paymentMode}) for ${targetAccount.name} — ${payee}`,
      });
      continue;
    }

    if (action.kind === 'delete_transaction') {
      const target = transactions.find((t) => t.id === action.transactionId);
      if (!target) {
        warnings.push(`Could not find transaction "${action.transactionId}" to delete.`);
        continue;
      }
      if (lockedMonths.has(target.date.slice(0, 7))) {
        warnings.push(
          `Cannot delete ${target.voucherNumber ?? target.id}: month ${target.date.slice(0, 7)} is locked.`,
        );
        continue;
      }
      transactions = transactions.filter((t) => t.id !== target.id);
      applied.push({
        kind: 'delete_transaction',
        summary: `Deleted ${target.voucherNumber ?? target.type.toUpperCase()} ₹${target.amount.toLocaleString('en-IN')} (${target.payee})`,
      });
      continue;
    }

    if (action.kind === 'update_opening_balance') {
      const nextBal = Number(action.openingBalance);
      if (!Number.isFinite(nextBal) || nextBal < 0 || nextBal > 1000000000) {
        warnings.push('Skipped opening balance update: amount must be non-negative.');
        continue;
      }
      openingBalance = Math.round(nextBal * 100) / 100;
      applied.push({
        kind: 'update_opening_balance',
        summary: `Updated company opening cash balance to ₹${openingBalance.toLocaleString('en-IN')}`,
      });
      continue;
    }

    if (action.kind === 'create_salary') {
      const employeeName = String(action.employeeName ?? '').trim().slice(0, 80);
      const roleTitle = String(action.roleTitle ?? '').trim().slice(0, 100) || 'Staff Member';
      const initialSalary = Number(action.initialSalary);
      if (!employeeName || !Number.isFinite(initialSalary) || initialSalary < 0) {
        warnings.push(`Skipped salary creation for "${employeeName || 'Unknown'}": invalid input.`);
        continue;
      }
      const duplicate = salaries.find(
        (s) => s.employeeName.toLowerCase() === employeeName.toLowerCase(),
      );
      if (duplicate) {
        warnings.push(
          `${duplicate.employeeName}'s salary is already locked. Use a salary revision instead.`,
        );
        continue;
      }
      const rounded = Math.round(initialSalary * 100) / 100;
      const record: SalaryRecord = {
        id: `sal-${shortUuid()}`,
        employeeName,
        roleTitle,
        initialSalary: rounded,
        currentSalary: rounded,
        isLocked: true,
        createdAt: new Date().toISOString(),
        revisions: [],
      };
      salaries = [...salaries, record];
      applied.push({
        kind: 'create_salary',
        summary: `Created & locked salary for ${employeeName} at ₹${rounded.toLocaleString('en-IN')}/mo`,
      });
      continue;
    }

    if (action.kind === 'revise_salary') {
      const q = String(action.employeeName ?? '').trim().toLowerCase();
      const idx = salaries.findIndex(
        (s) =>
          s.employeeName.toLowerCase() === q ||
          s.linkedAccountId?.toLowerCase() === q ||
          s.employeeName.toLowerCase().includes(q),
      );
      if (idx === -1) {
        warnings.push(`No payroll record found for "${action.employeeName}".`);
        continue;
      }
      const target = salaries[idx];
      const amt = Number(action.amount);
      if (!Number.isFinite(amt) || amt <= 0) {
        warnings.push(`Skipped salary revision for ${target.employeeName}: amount must be > ₹0.`);
        continue;
      }
      const direction = action.direction === 'decrement' ? 'decrement' : 'increment';
      const signedDelta =
        direction === 'decrement'
          ? -Math.round(amt * 100) / 100
          : Math.round(amt * 100) / 100;
      if (target.currentSalary + signedDelta < 0) {
        warnings.push(`Skipped salary revision for ${target.employeeName}: cannot drop below ₹0.`);
        continue;
      }
      const effectiveDate = normalizeIsoDateLoose(action.effectiveDate, todayIso);
      const reason = String(action.reason ?? '').trim().slice(0, 160) || 'AI-logged revision';
      const revision: SalaryRevision = {
        id: `rev-${shortUuid()}`,
        direction,
        deltaAmount: signedDelta,
        previousSalary: target.currentSalary,
        newSalary: computeCurrentSalary(target.initialSalary, [
          ...target.revisions,
          { deltaAmount: signedDelta },
        ]),
        effectiveDate,
        reason,
        createdAt: new Date().toISOString(),
        createdBy: actor.id,
      };
      const nextRevisions = [revision, ...target.revisions];
      const updated: SalaryRecord = {
        ...target,
        currentSalary: computeCurrentSalary(target.initialSalary, nextRevisions),
        revisions: nextRevisions,
      };
      salaries = salaries.map((s, i) => (i === idx ? updated : s));
      applied.push({
        kind: 'revise_salary',
        summary: `Revised ${target.employeeName}'s salary by ${signedDelta >= 0 ? '+' : ''}₹${signedDelta.toLocaleString('en-IN')} to ₹${updated.currentSalary.toLocaleString('en-IN')}`,
      });
    }
  }

  return {
    nextStore: {
      accounts,
      openingBalance,
      transactions,
      salaries,
      lockedMonths: current.lockedMonths ?? [],
    },
    applied,
    warnings,
  };
}
