import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  areVoucherLinesBalanced,
  calculateGstBreakdown,
  deriveVoucherLines,
  generateVoucherNumber,
  inferVoucherType,
  resolveCoaForCategory,
} from './src/lib/accountingEngine.ts';
import { applyAiActions, type AiAction } from './src/lib/aiActions.ts';
import { computeCurrentSalary } from './src/lib/finance.ts';
import {
  GeminiApiHttpError,
  interpretAccountingCommandWithAi,
  interpretExcelRowsWithAi,
} from './src/lib/geminiServer.ts';
import {
  FIXED_ACCOUNT_HOLDERS,
  INITIAL_COMPANY_OPENING_BALANCE,
  INITIAL_SEED_SALARIES,
  INITIAL_SEED_TRANSACTIONS,
} from './src/lib/seedData.ts';
import {
  PAYMENT_MODES,
  type AccountHolder,
  type AuditLogEntry,
  type BillRecord,
  type BillSettlementStatus,
  type GstMode,
  type GstRate,
  type LedgerEntryType,
  type LedgerTransaction,
  type PaymentMode,
  type SalaryRecord,
  type SalaryRevision,
  type VoucherLine,
  type VoucherType,
} from './src/lib/types.ts';

dotenv.config();

interface StoredCredential {
  salt: string;
  hash: string;
}

interface AtlasAccountingStore {
  initialized: boolean;
  pinLockEnabled: boolean;
  accounts: AccountHolder[];
  credentials: Record<string, StoredCredential>;
  openingBalance: number;
  transactions: LedgerTransaction[];
  salaries: SalaryRecord[];
  bills: BillRecord[];
  lockedMonths: string[];
  auditLogs: AuditLogEntry[];
}

interface AuthenticatedRequest extends Request {
  accountUser?: AccountHolder;
}

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.resolve(DATA_DIR, 'atlas_store.json');

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const VALID_ENTRY_TYPES: LedgerEntryType[] = ['taken', 'given', 'expense', 'revenue'];
const VALID_VOUCHER_TYPES: VoucherType[] = ['Payment', 'Receipt', 'Journal', 'Contra'];

const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function hashPin(pin: string, existingSalt?: string): StoredCredential {
  const salt = existingSalt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyPin(pin: string, stored: StoredCredential): boolean {
  const candidate = crypto.scryptSync(pin, stored.salt, 64);
  const expected = Buffer.from(stored.hash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function isValidFourDigitPin(pin: unknown): pin is string {
  return typeof pin === 'string' && /^\d{4}$/.test(pin.trim());
}

function appendAuditLog(
  store: AtlasAccountingStore,
  actor: AccountHolder,
  action: string,
  details: string,
  reference?: string,
): void {
  const entry: AuditLogEntry = {
    id: `aud-${crypto.randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
    actorId: actor.id,
    actorName: actor.name,
    action,
    details,
    reference,
  };
  store.auditLogs = [entry, ...store.auditLogs].slice(0, 1000);
}

function createInitialStore(): AtlasAccountingStore {
  return {
    initialized: false,
    pinLockEnabled: false,
    accounts: FIXED_ACCOUNT_HOLDERS,
    credentials: {},
    openingBalance: INITIAL_COMPANY_OPENING_BALANCE,
    transactions: INITIAL_SEED_TRANSACTIONS,
    salaries: INITIAL_SEED_SALARIES,
    bills: [],
    lockedMonths: [],
    auditLogs: [],
  };
}

function normalizeStoredTransactions(
  txs: LedgerTransaction[],
  accounts: AccountHolder[],
): LedgerTransaction[] {
  const runningList: LedgerTransaction[] = [];
  // Assign missing voucherNumbers chronologically from oldest to newest
  const chronological = [...txs].sort((a, b) =>
    a.date !== b.date ? a.date.localeCompare(b.date) : a.createdAt.localeCompare(b.createdAt),
  );
  const byId = new Map<string, LedgerTransaction>();

  for (const tx of chronological) {
    const voucherType = inferVoucherType(tx);
    const voucherNumber =
      tx.voucherNumber || generateVoucherNumber(voucherType, runningList, tx.date);
    const coa = resolveCoaForCategory(tx.category, tx.type, tx.coaId);
    const normalized: LedgerTransaction = {
      ...tx,
      voucherType,
      voucherNumber,
      coaId: tx.coaId ?? coa.id,
      coaName: tx.coaName ?? coa.name,
      reconciled: tx.paymentMode === 'Cash' ? true : Boolean(tx.reconciled),
    };
    normalized.lines = deriveVoucherLines(normalized, accounts);
    runningList.push(normalized);
    byId.set(normalized.id, normalized);
  }

  return txs.map((orig) => byId.get(orig.id) ?? orig);
}

function readStore(): AtlasAccountingStore {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_FILE)) {
    const initial = createInitialStore();
    fs.writeFileSync(STORE_FILE, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }

  try {
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AtlasAccountingStore>;

    const fixedById = new Map(FIXED_ACCOUNT_HOLDERS.map((a) => [a.id, a]));
    const customAccounts: AccountHolder[] = [];
    if (Array.isArray(parsed.accounts)) {
      for (const acc of parsed.accounts) {
        if (
          acc &&
          typeof acc.id === 'string' &&
          typeof acc.name === 'string' &&
          !fixedById.has(acc.id)
        ) {
          customAccounts.push({
            id: acc.id,
            name: acc.name,
            username: acc.username || acc.id,
            email: acc.email || `${acc.id}@atlastrails.in`,
            role: acc.role === 'admin' ? 'admin' : 'member',
            designation: acc.designation || 'Account Holder',
          });
        }
      }
    }

    const accounts = [...FIXED_ACCOUNT_HOLDERS, ...customAccounts];
    const rawTransactions = Array.isArray(parsed.transactions)
      ? parsed.transactions
      : INITIAL_SEED_TRANSACTIONS;

    return {
      initialized: Boolean(parsed.initialized),
      pinLockEnabled: Boolean(parsed.pinLockEnabled),
      accounts,
      credentials:
        parsed.credentials && typeof parsed.credentials === 'object' ? parsed.credentials : {},
      openingBalance:
        typeof parsed.openingBalance === 'number' && Number.isFinite(parsed.openingBalance)
          ? parsed.openingBalance
          : INITIAL_COMPANY_OPENING_BALANCE,
      transactions: normalizeStoredTransactions(rawTransactions, accounts),
      salaries: Array.isArray(parsed.salaries) ? parsed.salaries : INITIAL_SEED_SALARIES,
      bills: Array.isArray(parsed.bills) ? parsed.bills : [],
      lockedMonths: Array.isArray(parsed.lockedMonths)
        ? parsed.lockedMonths.filter((m): m is string => /^\d{4}-\d{2}$/.test(String(m)))
        : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
    };
  } catch {
    const fallback = createInitialStore();
    fs.writeFileSync(STORE_FILE, JSON.stringify(fallback, null, 2), 'utf8');
    return fallback;
  }
}

function writeStore(store: AtlasAccountingStore): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${STORE_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpFile, STORE_FILE);
}

function signSessionToken(accountId: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: accountId,
      exp: Date.now() + TOKEN_TTL_MS,
      nonce: crypto.randomBytes(8).toString('hex'),
    }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (!decoded.sub || typeof decoded.exp !== 'number' || decoded.exp < Date.now()) {
      return null;
    }
    return decoded.sub;
  } catch {
    return null;
  }
}

function isVaultConfigured(store: AtlasAccountingStore): boolean {
  const envAdminPin = process.env.ATLAS_ADMIN_PIN?.trim();
  if (envAdminPin && isValidFourDigitPin(envAdminPin)) {
    return true;
  }
  return store.initialized && Boolean(store.credentials.nitin);
}

function findAccountByIdentifier(
  accounts: AccountHolder[],
  identifier: string,
): AccountHolder | undefined {
  const normalized = identifier.trim().toLowerCase();
  return accounts.find(
    (a) =>
      a.id.toLowerCase() === normalized ||
      a.username.toLowerCase() === normalized ||
      a.email.toLowerCase() === normalized ||
      a.name.toLowerCase() === normalized,
  );
}

function verifyAccountCredential(
  store: AtlasAccountingStore,
  account: AccountHolder,
  pin: string,
): boolean {
  const envAdminPin = process.env.ATLAS_ADMIN_PIN?.trim();
  const envMemberPin = process.env.ATLAS_MEMBER_PIN?.trim() ?? process.env.ATLAS_PARTNER_PIN?.trim();

  if (account.role === 'admin' && envAdminPin && isValidFourDigitPin(envAdminPin)) {
    const a = Buffer.from(pin);
    const b = Buffer.from(envAdminPin);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  const stored = store.credentials[account.id];
  if (stored) {
    return verifyPin(pin, stored);
  }

  if (account.role === 'member' && envMemberPin && isValidFourDigitPin(envMemberPin)) {
    const a = Buffer.from(pin);
    const b = Buffer.from(envMemberPin);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  return false;
}

function validateTransactionPayload(
  body: Record<string, unknown>,
  store: AtlasAccountingStore,
  actor: AccountHolder,
  extraExisting: LedgerTransaction[] = [],
): { ok: true; tx: LedgerTransaction } | { ok: false; status: number; error: string } {
  const rawDate = typeof body.date === 'string' ? body.date.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    return { ok: false, status: 400, error: 'Valid date (YYYY-MM-DD) is required.' };
  }

  const monthKey = rawDate.slice(0, 7);
  if (store.lockedMonths.includes(monthKey)) {
    return {
      ok: false,
      status: 423,
      error: `Month ${monthKey} is locked for accounting close. Post an adjusting Journal Voucher in an open month or unlock the period first.`,
    };
  }

  const requestedVoucherType = VALID_VOUCHER_TYPES.includes(body.voucherType as VoucherType)
    ? (body.voucherType as VoucherType)
    : undefined;

  const type = VALID_ENTRY_TYPES.includes(body.type as LedgerEntryType)
    ? (body.type as LedgerEntryType)
    : requestedVoucherType === 'Receipt'
      ? 'revenue'
      : requestedVoucherType === 'Contra'
        ? 'expense'
        : requestedVoucherType === 'Journal'
          ? 'given'
          : (body.type as LedgerEntryType);

  if (!VALID_ENTRY_TYPES.includes(type)) {
    return {
      ok: false,
      status: 400,
      error: 'Transaction type must be taken, given, expense, or revenue.',
    };
  }

  const requestedAccountId =
    typeof body.accountId === 'string' ? body.accountId.trim().toLowerCase() : actor.id;
  const account = store.accounts.find((a) => a.id === requestedAccountId) ?? actor;

  let customLines: VoucherLine[] | undefined;
  let computedAmount = typeof body.amount === 'number' ? body.amount : Number(body.amount);

  if (requestedVoucherType === 'Journal' && Array.isArray(body.lines) && body.lines.length >= 2) {
    const parsedLines: VoucherLine[] = body.lines.map((l) => {
      const lineObj = (l ?? {}) as Record<string, unknown>;
      return {
        coaId: String(lineObj.coaId ?? '').trim(),
        coaName: String(lineObj.coaName ?? '').trim().slice(0, 100),
        debit: Math.round(Math.max(0, Number(lineObj.debit ?? 0)) * 100) / 100,
        credit: Math.round(Math.max(0, Number(lineObj.credit ?? 0)) * 100) / 100,
      };
    });
    if (!areVoucherLinesBalanced(parsedLines)) {
      return {
        ok: false,
        status: 400,
        error: 'Double-entry validation failed: Total Debit (Dr) must equal Total Credit (Cr) and exceed ₹0.',
      };
    }
    customLines = parsedLines;
    computedAmount =
      Math.round(parsedLines.reduce((s, l) => s + l.debit, 0) * 100) / 100;
  }

  if (!Number.isFinite(computedAmount) || computedAmount <= 0 || computedAmount > 100000000) {
    return {
      ok: false,
      status: 400,
      error: 'Amount must be a positive number up to ₹10,00,00,000.',
    };
  }

  const paymentMode = PAYMENT_MODES.includes(body.paymentMode as PaymentMode)
    ? (body.paymentMode as PaymentMode)
    : requestedVoucherType === 'Contra'
      ? 'NetBanking'
      : (body.paymentMode as PaymentMode);

  if (!PAYMENT_MODES.includes(paymentMode)) {
    return {
      ok: false,
      status: 400,
      error: 'Payment Mode must be UPI, NetBanking, Cash, or Card / Other.',
    };
  }

  const category = typeof body.category === 'string' ? body.category.trim().slice(0, 80) : '';
  if (!category) {
    return { ok: false, status: 400, error: 'Category / Ledger Head is required.' };
  }

  const payee = typeof body.payee === 'string' ? body.payee.trim().slice(0, 120) : '';
  if (!payee) {
    return { ok: false, status: 400, error: 'Vendor / Payee / Party name is required.' };
  }

  const description =
    typeof body.description === 'string' ? body.description.trim().slice(0, 240) : '';
  if (!description) {
    return { ok: false, status: 400, error: 'Narration / Remarks are required.' };
  }

  const contraDirection =
    body.contraDirection === 'cash_to_bank'
      ? 'cash_to_bank'
      : body.contraDirection === 'bank_to_cash'
        ? 'bank_to_cash'
        : undefined;

  const voucherType = inferVoucherType({
    type,
    voucherType: requestedVoucherType,
    contraDirection,
  });

  const gstRateRaw = Number(body.gstRate ?? 0);
  const gstRate: GstRate =
    gstRateRaw === 5 || gstRateRaw === 12 || gstRateRaw === 18 ? gstRateRaw : 0;
  const gstMode: GstMode = body.gstMode === 'igst' ? 'igst' : 'cgst_sgst';
  const tdsRate =
    typeof body.tdsRate === 'number' && Number.isFinite(body.tdsRate) && body.tdsRate >= 0
      ? Math.min(30, body.tdsRate)
      : 0;
  const isGstInclusive = body.isGstInclusive !== false;

  const breakdown = customLines
    ? {
        baseAmount: computedAmount,
        gstRate: 0 as GstRate,
        gstMode,
        gstAmount: 0,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: 0,
        tdsRate,
        tdsAmount: tdsRate > 0 ? Math.round((computedAmount * tdsRate) / 100 * 100) / 100 : 0,
        totalAmount: computedAmount,
      }
    : calculateGstBreakdown({
        amount: computedAmount,
        gstRate,
        gstMode,
        isInclusive: isGstInclusive,
        tdsRate,
      });

  const voucherNumber = generateVoucherNumber(
    voucherType,
    [...extraExisting, ...store.transactions],
    rawDate,
  );
  const explicitCoaId = typeof body.coaId === 'string' ? body.coaId.trim() : undefined;
  const resolvedCoa = resolveCoaForCategory(category, type, explicitCoaId);

  const invoiceNumber =
    typeof body.invoiceNumber === 'string' ? body.invoiceNumber.trim().slice(0, 60) : '';
  const partyGstin =
    typeof body.partyGstin === 'string' ? body.partyGstin.trim().toUpperCase().slice(0, 20) : '';
  const billAttachmentName =
    typeof body.billAttachmentName === 'string' ? body.billAttachmentName.trim().slice(0, 120) : '';
  const billAttachmentDataUrl =
    typeof body.billAttachmentDataUrl === 'string' &&
    body.billAttachmentDataUrl.startsWith('data:') &&
    body.billAttachmentDataUrl.length <= 750000
      ? body.billAttachmentDataUrl
      : '';

  const tx: LedgerTransaction = {
    id: `tx-${crypto.randomUUID().slice(0, 8)}`,
    date: rawDate,
    type,
    voucherType,
    voucherNumber,
    coaId: resolvedCoa.id,
    coaName: resolvedCoa.name,
    contraDirection,
    accountId: account.id,
    accountName: account.name,
    category,
    payee,
    description,
    amount: breakdown.totalAmount,
    baseAmount: breakdown.baseAmount,
    gstRate: breakdown.gstRate,
    gstMode: breakdown.gstMode,
    gstAmount: breakdown.gstAmount,
    cgstAmount: breakdown.cgstAmount,
    sgstAmount: breakdown.sgstAmount,
    igstAmount: breakdown.igstAmount,
    tdsRate: breakdown.tdsRate || undefined,
    tdsAmount: breakdown.tdsAmount || undefined,
    invoiceNumber: invoiceNumber || undefined,
    partyGstin: partyGstin || undefined,
    billAttachmentName: billAttachmentName || undefined,
    billAttachmentDataUrl: billAttachmentDataUrl || undefined,
    paymentMode,
    isAdjustment: Boolean(body.isAdjustment),
    reconciled: paymentMode === 'Cash',
    createdAt: new Date().toISOString(),
    createdBy: actor.id,
    lines: customLines,
  };

  tx.lines = deriveVoucherLines(tx, store.accounts);

  return { ok: true, tx };
}

function computeBillStatus(totalAmount: number, paidAmount: number, dueDate: string): BillSettlementStatus {
  if (paidAmount >= totalAmount - 0.01) return 'Paid';
  if (paidAmount > 0.01) return 'Partially Paid';
  const today = new Date().toISOString().slice(0, 10);
  if (dueDate && dueDate < today) return 'Overdue';
  return 'Unpaid';
}

function requireAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const store = readStore();
  const requestedHeader =
    typeof req.headers['x-atlas-account'] === 'string'
      ? req.headers['x-atlas-account'].trim().toLowerCase()
      : '';

  const authHeader = req.headers.authorization;
  let tokenAccountId: string | null = null;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    tokenAccountId =
      verifySessionToken(token) ??
      (store.accounts.some((a) => a.id === token) ? token : null);
  }

  const targetId = tokenAccountId ?? (requestedHeader || 'nitin');
  const accountUser =
    store.accounts.find((a) => a.id === targetId) ??
    store.accounts.find((a) => a.role === 'admin') ??
    store.accounts[0];

  req.accountUser = accountUser;
  next();
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '3mb' }));

  app.get('/api/auth/status', (_req: Request, res: Response) => {
    const store = readStore();
    res.json({
      initialized: isVaultConfigured(store),
      pinLockEnabled: store.pinLockEnabled,
      accounts: store.accounts.map((a) => ({
        id: a.id,
        name: a.name,
        username: a.username,
        email: a.email,
        role: a.role,
        designation: a.designation,
      })),
    });
  });

  app.post('/api/auth/bootstrap', (req: Request, res: Response) => {
    const store = readStore();
    if (isVaultConfigured(store)) {
      res.status(403).json({ error: 'Access vault is already initialized.' });
      return;
    }

    const adminPin = typeof req.body?.adminPin === 'string' ? req.body.adminPin.trim() : '';
    const memberPin = typeof req.body?.memberPin === 'string' ? req.body.memberPin.trim() : '';

    if (!isValidFourDigitPin(adminPin)) {
      res.status(400).json({ error: 'Admin 4-digit PIN for Nitin is required.' });
      return;
    }
    if (!isValidFourDigitPin(memberPin)) {
      res
        .status(400)
        .json({ error: 'Initial 4-digit PIN for Rahul, Ritika, and Amit is required.' });
      return;
    }

    const credentials: Record<string, StoredCredential> = {};
    for (const acc of store.accounts) {
      credentials[acc.id] = hashPin(acc.role === 'admin' ? adminPin : memberPin);
    }

    store.credentials = credentials;
    store.initialized = true;
    const adminUser = store.accounts.find((a) => a.role === 'admin') ?? store.accounts[0];
    appendAuditLog(store, adminUser, 'Vault Activated', 'Configured initial 4-digit access PINs.');
    writeStore(store);

    const token = signSessionToken(adminUser.id);
    res.status(201).json({ token, user: adminUser });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const clientKey = req.ip ?? 'unknown';
    const now = Date.now();
    const record = loginAttempts.get(clientKey);
    if (record && record.resetAt > now && record.count >= 20) {
      res.status(429).json({ error: 'Too many login attempts. Please wait a few minutes.' });
      return;
    }

    const store = readStore();
    if (!isVaultConfigured(store)) {
      res.status(409).json({ error: 'Workspace access PINs have not been activated yet.' });
      return;
    }

    const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';

    if (!identifier || !isValidFourDigitPin(pin)) {
      res.status(400).json({ error: 'Enter a valid username/email and 4-digit PIN.' });
      return;
    }

    const account = findAccountByIdentifier(store.accounts, identifier);
    if (!account || !verifyAccountCredential(store, account, pin)) {
      const nextCount = record && record.resetAt > now ? record.count + 1 : 1;
      loginAttempts.set(clientKey, {
        count: nextCount,
        resetAt: record && record.resetAt > now ? record.resetAt : now + 5 * 60 * 1000,
      });
      res.status(401).json({ error: 'Invalid credentials or 4-digit PIN.' });
      return;
    }

    loginAttempts.delete(clientKey);
    const token = signSessionToken(account.id);
    res.json({ token, user: account });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.accountUser });
  });

  app.post('/api/accounts/pin', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.accountUser!;
    const targetAccountId =
      typeof req.body?.accountId === 'string' ? req.body.accountId.trim() : actor.id;
    const newPin = typeof req.body?.newPin === 'string' ? req.body.newPin.trim() : '';
    const currentPin = typeof req.body?.currentPin === 'string' ? req.body.currentPin.trim() : '';

    if (!isValidFourDigitPin(newPin)) {
      res.status(400).json({ error: 'New PIN must be exactly 4 digits.' });
      return;
    }

    const store = readStore();
    const target = store.accounts.find((a) => a.id === targetAccountId);
    if (!target) {
      res.status(404).json({ error: 'Account holder not found.' });
      return;
    }

    if (actor.role !== 'admin') {
      if (target.id !== actor.id) {
        res.status(403).json({ error: 'Only Admin can change another member PIN.' });
        return;
      }
      if (!isValidFourDigitPin(currentPin) || !verifyAccountCredential(store, actor, currentPin)) {
        res.status(401).json({ error: 'Current 4-digit PIN is incorrect.' });
        return;
      }
    }

    store.credentials[target.id] = hashPin(newPin);
    store.initialized = true;
    appendAuditLog(store, actor, 'PIN Updated', `Updated 4-digit access PIN for ${target.name}.`);
    writeStore(store);

    res.json({ ok: true, accountId: target.id });
  });

  app.post('/api/accounting/pin-lock', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.accountUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Admins (Nitin or Ritika) can toggle the PIN Lock Wall.' });
      return;
    }
    const store = readStore();
    const enabled = Boolean(req.body?.enabled);
    store.pinLockEnabled = enabled;
    appendAuditLog(
      store,
      actor,
      'Security Setting',
      `${enabled ? 'Enabled' : 'Disabled'} workspace PIN Login Wall.`,
    );
    writeStore(store);
    res.json({ pinLockEnabled: store.pinLockEnabled, initialized: isVaultConfigured(store) });
  });

  app.post('/api/auth/register', (_req: Request, res: Response) => {
    res
      .status(403)
      .json({ error: 'Public sign-ups are disabled. Access is limited to authorized accounts.' });
  });

  // Main accounting payload
  app.get('/api/accounting', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    const store = readStore();
    res.json({
      accounts: store.accounts,
      openingBalance: store.openingBalance,
      transactions: store.transactions,
      salaries: store.salaries,
      bills: store.bills,
      lockedMonths: store.lockedMonths,
      auditLogs: store.auditLogs,
      pinLockEnabled: store.pinLockEnabled,
      vaultInitialized: isVaultConfigured(store),
    });
  });

  app.post('/api/accounts', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.accountUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Admins (Nitin or Ritika) can add company accounts.' });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 60) : '';
    const designation =
      typeof req.body?.designation === 'string' ? req.body.designation.trim().slice(0, 80) : '';
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().slice(0, 100) : '';
    const role = req.body?.role === 'admin' ? 'admin' : 'member';
    const initialSalaryRaw =
      req.body?.initialSalary === undefined || req.body?.initialSalary === ''
        ? 0
        : Number(req.body.initialSalary);

    if (name.length < 2) {
      res.status(400).json({ error: 'Account holder name must be at least 2 characters.' });
      return;
    }
    if (designation.length < 2) {
      res.status(400).json({ error: 'Designation / Role title is required.' });
      return;
    }
    if (!Number.isFinite(initialSalaryRaw) || initialSalaryRaw < 0 || initialSalaryRaw > 10000000) {
      res.status(400).json({ error: 'Initial monthly salary must be ₹0 or greater.' });
      return;
    }

    const store = readStore();
    const baseSlug =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || `member-${crypto.randomUUID().slice(0, 4)}`;

    const duplicateName = store.accounts.find(
      (a) => a.name.toLowerCase() === name.toLowerCase() || a.username.toLowerCase() === baseSlug,
    );
    if (duplicateName) {
      res.status(409).json({ error: `An account for "${duplicateName.name}" already exists.` });
      return;
    }

    const email = rawEmail || `${baseSlug}@atlastrails.in`;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Provide a valid email address.' });
      return;
    }

    const duplicateEmail = store.accounts.find(
      (a) => a.email.toLowerCase() === email.toLowerCase(),
    );
    if (duplicateEmail) {
      res.status(409).json({ error: `Email "${email}" is already assigned to ${duplicateEmail.name}.` });
      return;
    }

    let id = baseSlug;
    let suffix = 2;
    while (store.accounts.some((a) => a.id === id)) {
      id = `${baseSlug}-${suffix}`;
      suffix += 1;
    }

    const newAccount: AccountHolder = {
      id,
      name,
      username: id,
      email,
      role,
      designation,
    };

    const roundedSalary = Math.round(initialSalaryRaw * 100) / 100;
    const newSalary: SalaryRecord = {
      id: `sal-${id}`,
      employeeName: name,
      roleTitle: `${designation} (${role === 'admin' ? 'Admin' : 'Account Holder'})`,
      linkedAccountId: id,
      initialSalary: roundedSalary,
      currentSalary: roundedSalary,
      isLocked: true,
      createdAt: new Date().toISOString(),
      revisions: [],
    };

    store.accounts = [...store.accounts, newAccount];
    store.salaries = [...store.salaries, newSalary];
    appendAuditLog(
      store,
      actor,
      'Account Created',
      `Added ${role} account for ${name} (${designation}) with ₹${roundedSalary.toLocaleString('en-IN')} initial salary.`,
      id,
    );
    writeStore(store);

    res.status(201).json({ account: newAccount, salary: newSalary, auditLogs: store.auditLogs });
  });

  app.post('/api/company/opening-balance', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.accountUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Admins (Nitin or Ritika) can update company opening cash balance.' });
      return;
    }
    const openingBalance = Number(req.body?.openingBalance);
    if (!Number.isFinite(openingBalance) || openingBalance < 0 || openingBalance > 1000000000) {
      res.status(400).json({ error: 'Provide a valid non-negative opening balance in INR.' });
      return;
    }
    const store = readStore();
    store.openingBalance = Math.round(openingBalance * 100) / 100;
    appendAuditLog(
      store,
      actor,
      'Opening Balance Updated',
      `Set opening Bank/Capital balance to ₹${store.openingBalance.toLocaleString('en-IN')}.`,
    );
    writeStore(store);
    res.json({ openingBalance: store.openingBalance, auditLogs: store.auditLogs });
  });

  app.post('/api/transactions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.accountUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Admins (Nitin or Ritika) can record or adjust entries.' });
      return;
    }
    const store = readStore();
    const check = validateTransactionPayload((req.body ?? {}) as Record<string, unknown>, store, actor);
    if (!check.ok) {
      res.status(check.status).json({ error: check.error });
      return;
    }

    store.transactions = [check.tx, ...store.transactions];
    appendAuditLog(
      store,
      actor,
      `${check.tx.voucherType} Voucher Posted`,
      `${check.tx.voucherNumber} · ${check.tx.payee} · ₹${check.tx.amount.toLocaleString('en-IN')} (${check.tx.paymentMode})`,
      check.tx.voucherNumber,
    );
    writeStore(store);
    res.status(201).json({ transaction: check.tx, auditLogs: store.auditLogs });
  });

  app.post('/api/transactions/bulk', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.accountUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Admins (Nitin or Ritika) can import Excel entries.' });
      return;
    }
    const items = Array.isArray(req.body?.transactions) ? req.body.transactions : null;
    if (!items || items.length === 0) {
      res.status(400).json({ error: 'Provide at least one validated row to import.' });
      return;
    }
    if (items.length > 500) {
      res.status(400).json({ error: 'Maximum 500 rows can be imported in a single upload.' });
      return;
    }

    const store = readStore();
    const validated: LedgerTransaction[] = [];

    for (let i = 0; i < items.length; i += 1) {
      const check = validateTransactionPayload(
        (items[i] ?? {}) as Record<string, unknown>,
        store,
        actor,
        validated,
      );
      if (!check.ok) {
        res.status(check.status).json({ error: `Row ${i + 1}: ${check.error}` });
        return;
      }
      validated.push(check.tx);
    }

    store.transactions = [...validated, ...store.transactions];
    appendAuditLog(
      store,
      actor,
      'Excel Bulk Import',
      `Imported ${validated.length} accounting voucher(s) from spreadsheet.`,
      validated[0]?.voucherNumber,
    );
    writeStore(store);

    res.status(201).json({
      importedCount: validated.length,
      transactions: validated,
      auditLogs: store.auditLogs,
    });
  });

  app.post('/api/transactions/:id/reconcile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.accountUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Admins can update Bank Reconciliation status.' });
      return;
    }
    const store = readStore();
    const idx = store.transactions.findIndex((t) => t.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Voucher not found.' });
      return;
    }
    const target = store.transactions[idx];
    if (target.paymentMode === 'Cash') {
      res.status(400).json({ error: 'Cash-in-Hand vouchers are settled immediately and do not require bank clearance.' });
      return;
    }
    const reconciled = Boolean(req.body?.reconciled);
    const updated: LedgerTransaction = {
      ...target,
      reconciled,
      reconciledDate: reconciled ? new Date().toISOString().slice(0, 10) : undefined,
    };
    store.transactions[idx] = updated;
    appendAuditLog(
      store,
      actor,
      'Bank Reconciliation (BRS)',
      `Marked ${target.voucherNumber ?? target.id} (${target.payee}) as ${reconciled ? 'Cleared in Bank' : 'Uncleared'}.`,
      target.voucherNumber,
    );
    writeStore(store);
    res.json({ transaction: updated, auditLogs: store.auditLogs });
  });

  app.delete('/api/transactions/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.accountUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Admins (Nitin or Ritika) can delete entries.' });
      return;
    }
    const id = req.params.id;
    const store = readStore();
    const target = store.transactions.find((t) => t.id === id);
    if (!target) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    const monthKey = target.date.slice(0, 7);
    if (store.lockedMonths.includes(monthKey)) {
      res.status(423).json({
        error: `Cannot delete ${target.voucherNumber ?? target.id}: month ${monthKey} is locked. Post a reversing Journal Voucher in an open month instead.`,
      });
      return;
    }
    store.transactions = store.transactions.filter((t) => t.id !== id);
    appendAuditLog(
      store,
      actor,
      'Voucher Deleted',
      `Deleted ${target.voucherNumber ?? target.type.toUpperCase()} for ${target.payee} (₹${target.amount.toLocaleString('en-IN')}).`,
      target.voucherNumber,
    );
    writeStore(store);
    res.json({ deletedId: id, auditLogs: store.auditLogs });
  });

  // Month-End Period Lock
  app.post('/api/accounting/period-lock', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.accountUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Admins (Nitin or Ritika) can lock or unlock accounting months.' });
      return;
    }
    const month = typeof req.body?.month === 'string' ? req.body.month.trim() : '';
    const locked = Boolean(req.body?.locked);
    if (!/^\d{4}-\d{2}$/.test(month)) {
      res.status(400).json({ error: 'Month must be in YYYY-MM format (e.g. 2026-12).' });
      return;
    }
    const store = readStore();
    const set = new Set(store.lockedMonths);
    if (locked) set.add(month);
    else set.delete(month);
    store.lockedMonths = Array.from(set).sort().reverse();
    appendAuditLog(
      store,
      actor,
      locked ? 'Month Locked' : 'Month Unlocked',
      `${locked ? 'Locked' : 'Re-opened'} accounting period ${month}.`,
      month,
    );
    writeStore(store);
    res.json({ lockedMonths: store.lockedMonths, auditLogs: store.auditLogs });
  });

  // Bills & Client Invoices
  app.get('/api/bills', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    const store = readStore();
    res.json({ bills: store.bills });
  });

  app.post('/api/bills', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.accountUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Admins can create vendor bills or client invoices.' });
      return;
    }

    const kind = req.body?.kind === 'client_invoice' ? 'client_invoice' : 'vendor_bill';
    const date = typeof req.body?.date === 'string' ? req.body.date.trim() : '';
    const dueDate = typeof req.body?.dueDate === 'string' ? req.body.dueDate.trim() : date;
    const partyName = typeof req.body?.partyName === 'string' ? req.body.partyName.trim().slice(0, 120) : '';
    const partyGstin = typeof req.body?.partyGstin === 'string' ? req.body.partyGstin.trim().toUpperCase().slice(0, 20) : '';
    const invoiceNumber = typeof req.body?.invoiceNumber === 'string' ? req.body.invoiceNumber.trim().slice(0, 60) : '';
    const category = typeof req.body?.category === 'string' ? req.body.category.trim().slice(0, 80) : '';
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 240) : '';
    const amountRaw = Number(req.body?.amount);
    const gstRateRaw = Number(req.body?.gstRate ?? 0);
    const gstRate: GstRate = gstRateRaw === 5 || gstRateRaw === 12 || gstRateRaw === 18 ? gstRateRaw : 0;
    const isGstInclusive = req.body?.isGstInclusive !== false;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      res.status(400).json({ error: 'Valid bill date and due date (YYYY-MM-DD) are required.' });
      return;
    }
    if (!partyName || !invoiceNumber || !category) {
      res.status(400).json({ error: 'Party name, invoice number, and category are required.' });
      return;
    }
    if (!Number.isFinite(amountRaw) || amountRaw <= 0) {
      res.status(400).json({ error: 'Invoice amount must be greater than ₹0.' });
      return;
    }

    const breakdown = calculateGstBreakdown({
      amount: amountRaw,
      gstRate,
      gstMode: 'cgst_sgst',
      isInclusive: isGstInclusive,
    });

    const attachmentName =
      typeof req.body?.attachmentName === 'string' ? req.body.attachmentName.trim().slice(0, 120) : '';
    const attachmentDataUrl =
      typeof req.body?.attachmentDataUrl === 'string' &&
      req.body.attachmentDataUrl.startsWith('data:') &&
      req.body.attachmentDataUrl.length <= 750000
        ? req.body.attachmentDataUrl
        : '';

    const store = readStore();
    const bill: BillRecord = {
      id: `bill-${crypto.randomUUID().slice(0, 8)}`,
      kind,
      date,
      dueDate,
      partyName,
      partyGstin: partyGstin || undefined,
      invoiceNumber,
      category,
      baseAmount: breakdown.baseAmount,
      gstRate: breakdown.gstRate,
      gstAmount: breakdown.gstAmount,
      totalAmount: breakdown.totalAmount,
      paidAmount: 0,
      status: computeBillStatus(breakdown.totalAmount, 0, dueDate),
      notes: notes || undefined,
      attachmentName: attachmentName || undefined,
      attachmentDataUrl: attachmentDataUrl || undefined,
      createdAt: new Date().toISOString(),
      createdBy: actor.id,
    };

    store.bills = [bill, ...store.bills];
    appendAuditLog(
      store,
      actor,
      kind === 'client_invoice' ? 'Client Invoice Created' : 'Vendor Bill Logged',
      `${invoiceNumber} · ${partyName} · Total ₹${bill.totalAmount.toLocaleString('en-IN')}`,
      invoiceNumber,
    );
    writeStore(store);

    res.status(201).json({ bill, auditLogs: store.auditLogs });
  });

  app.post('/api/bills/:id/pay', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.accountUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Admins can record bill payments or invoice receipts.' });
      return;
    }

    const store = readStore();
    const idx = store.bills.findIndex((b) => b.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Bill / Invoice not found.' });
      return;
    }
    const bill = store.bills[idx];
    const remaining = Math.round((bill.totalAmount - bill.paidAmount) * 100) / 100;
    if (remaining <= 0.01) {
      res.status(400).json({ error: 'This bill/invoice is already fully Paid.' });
      return;
    }

    const payAmount = Number(req.body?.amount ?? remaining);
    const paymentDate =
      typeof req.body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.date.trim())
        ? req.body.date.trim()
        : new Date().toISOString().slice(0, 10);
    const paymentMode = PAYMENT_MODES.includes(req.body?.paymentMode as PaymentMode)
      ? (req.body.paymentMode as PaymentMode)
      : 'UPI';

    if (!Number.isFinite(payAmount) || payAmount <= 0 || payAmount > remaining + 0.01) {
      res.status(400).json({ error: `Payment amount must be between ₹1 and ₹${remaining.toLocaleString('en-IN')}.` });
      return;
    }

    // Proportional GST on settled installment
    const proportion = bill.totalAmount > 0 ? Math.min(1, payAmount / bill.totalAmount) : 1;
    const isClientInvoice = bill.kind === 'client_invoice';

    const txCheck = validateTransactionPayload(
      {
        date: paymentDate,
        accountId: actor.id,
        type: isClientInvoice ? 'revenue' : 'expense',
        voucherType: isClientInvoice ? 'Receipt' : 'Payment',
        category: bill.category,
        payee: bill.partyName,
        amount: Math.round(payAmount * 100) / 100,
        paymentMode,
        description: `${isClientInvoice ? 'Invoice receipt' : 'Bill payment'} against ${bill.invoiceNumber} (${Math.round(proportion * 100)}%)`,
        gstRate: bill.gstRate,
        gstMode: 'cgst_sgst',
        isGstInclusive: true,
        invoiceNumber: bill.invoiceNumber,
        partyGstin: bill.partyGstin,
      },
      store,
      actor,
    );

    if (!txCheck.ok) {
      res.status(txCheck.status).json({ error: txCheck.error });
      return;
    }

    const nextPaid = Math.min(bill.totalAmount, Math.round((bill.paidAmount + payAmount) * 100) / 100);
    const updatedBill: BillRecord = {
      ...bill,
      paidAmount: nextPaid,
      status: computeBillStatus(bill.totalAmount, nextPaid, bill.dueDate),
    };

    store.bills[idx] = updatedBill;
    store.transactions = [txCheck.tx, ...store.transactions];
    appendAuditLog(
      store,
      actor,
      isClientInvoice ? 'Invoice Receipt Posted' : 'Vendor Bill Paid',
      `${txCheck.tx.voucherNumber} · ${bill.invoiceNumber} (${bill.partyName}) · ₹${payAmount.toLocaleString('en-IN')} via ${paymentMode}`,
      txCheck.tx.voucherNumber,
    );
    writeStore(store);

    res.status(201).json({
      bill: updatedBill,
      transaction: txCheck.tx,
      auditLogs: store.auditLogs,
    });
  });

  app.delete('/api/bills/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.accountUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Admins can delete pending bills.' });
      return;
    }
    const store = readStore();
    const target = store.bills.find((b) => b.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Bill not found.' });
      return;
    }
    store.bills = store.bills.filter((b) => b.id !== req.params.id);
    appendAuditLog(
      store,
      actor,
      'Bill Removed',
      `Removed ${target.invoiceNumber} (${target.partyName}).`,
      target.invoiceNumber,
    );
    writeStore(store);
    res.json({ deletedId: req.params.id, auditLogs: store.auditLogs });
  });

  // Salary & Fixed Payroll Management (One-Time Lock + Upgrade/Revise Only)
  app.post('/api/salaries', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.accountUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Admins (Nitin or Ritika) can register fixed monthly salaries.' });
      return;
    }

    const employeeName =
      typeof req.body?.employeeName === 'string' ? req.body.employeeName.trim().slice(0, 80) : '';
    const roleTitle =
      typeof req.body?.roleTitle === 'string' ? req.body.roleTitle.trim().slice(0, 100) : '';
    const initialSalary = Number(req.body?.initialSalary);

    if (!employeeName) {
      res.status(400).json({ error: 'Employee name is required.' });
      return;
    }
    if (!roleTitle) {
      res.status(400).json({ error: 'Role / Designation is required.' });
      return;
    }
    if (!Number.isFinite(initialSalary) || initialSalary < 0 || initialSalary > 10000000) {
      res.status(400).json({ error: 'Initial monthly salary must be ₹0 or greater.' });
      return;
    }

    const store = readStore();
    const duplicate = store.salaries.find(
      (s) => s.employeeName.toLowerCase() === employeeName.toLowerCase(),
    );
    if (duplicate) {
      res.status(409).json({
        error: `${duplicate.employeeName}'s salary is already locked. Use "Upgrade / Revise Salary (+/-)" instead.`,
      });
      return;
    }

    const rounded = Math.round(initialSalary * 100) / 100;
    const record: SalaryRecord = {
      id: `sal-${crypto.randomUUID().slice(0, 8)}`,
      employeeName,
      roleTitle,
      initialSalary: rounded,
      currentSalary: rounded,
      isLocked: true,
      createdAt: new Date().toISOString(),
      revisions: [],
    };

    store.salaries = [...store.salaries, record];
    appendAuditLog(
      store,
      actor,
      'Salary Locked',
      `Set and locked monthly salary for ${employeeName} (${roleTitle}) at ₹${rounded.toLocaleString('en-IN')}.`,
      record.id,
    );
    writeStore(store);

    res.status(201).json({ salary: record, auditLogs: store.auditLogs });
  });

  app.post('/api/salaries/:id/revise', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.accountUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Admins (Nitin or Ritika) can log salary upgrades or revisions.' });
      return;
    }

    const id = req.params.id;
    const direction = req.body?.direction === 'decrement' ? 'decrement' : 'increment';
    const amount = Number(req.body?.amount);
    const effectiveDate =
      typeof req.body?.effectiveDate === 'string' ? req.body.effectiveDate.trim() : '';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 160) : '';

    if (!Number.isFinite(amount) || amount <= 0 || amount > 5000000) {
      res.status(400).json({ error: 'Revision amount must be greater than ₹0.' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
      res.status(400).json({ error: 'Valid effective date (YYYY-MM-DD) is required.' });
      return;
    }
    if (!reason) {
      res.status(400).json({ error: 'Reason / Revision note is required.' });
      return;
    }

    const store = readStore();
    const index = store.salaries.findIndex((s) => s.id === id);
    if (index === -1) {
      res.status(404).json({ error: 'Salary record not found.' });
      return;
    }

    const target = store.salaries[index];
    const signedDelta =
      direction === 'decrement'
        ? -Math.round(amount * 100) / 100
        : Math.round(amount * 100) / 100;

    if (target.currentSalary + signedDelta < 0) {
      res.status(400).json({ error: 'Revised monthly salary cannot drop below ₹0.' });
      return;
    }

    const nextRevisions: SalaryRevision[] = [
      {
        id: `rev-${crypto.randomUUID().slice(0, 8)}`,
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
      },
      ...target.revisions,
    ];

    const updated: SalaryRecord = {
      ...target,
      currentSalary: computeCurrentSalary(target.initialSalary, nextRevisions),
      revisions: nextRevisions,
    };

    store.salaries[index] = updated;
    appendAuditLog(
      store,
      actor,
      'Salary Revised',
      `Revised ${target.employeeName} by ${signedDelta >= 0 ? '+' : ''}₹${signedDelta.toLocaleString('en-IN')} to ₹${updated.currentSalary.toLocaleString('en-IN')} (${reason}).`,
      target.id,
    );
    writeStore(store);

    res.status(201).json({ salary: updated, auditLogs: store.auditLogs });
  });

  app.post('/api/accounting/reset-demo', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.accountUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Admins (Nitin or Ritika) can reset the accounting ledger.' });
      return;
    }
    const store = readStore();
    store.openingBalance = INITIAL_COMPANY_OPENING_BALANCE;
    store.transactions = INITIAL_SEED_TRANSACTIONS;
    store.bills = [];
    store.lockedMonths = [];
    store.salaries = store.accounts.map((acc) => ({
      id: `sal-${acc.id}`,
      employeeName: acc.name,
      roleTitle: `${acc.designation} (${acc.role === 'admin' ? 'Admin' : 'Account Holder'})`,
      linkedAccountId: acc.id,
      initialSalary: 0,
      currentSalary: 0,
      isLocked: true,
      createdAt: new Date().toISOString(),
      revisions: [],
    }));
    appendAuditLog(store, actor, 'Ledger Reset', 'Cleared vouchers/bills and reset balances to ₹0.');
    writeStore(store);

    res.json({
      openingBalance: store.openingBalance,
      transactions: store.transactions,
      salaries: store.salaries,
      bills: store.bills,
      lockedMonths: store.lockedMonths,
      auditLogs: store.auditLogs,
    });
  });

  // Smart AI Endpoints (Admin-only for ledger mutations, powered by Gemini API server-side)
  app.post('/api/ai/command', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const clientStore =
      req.body?.store && Array.isArray(req.body.store.accounts)
        ? {
            accounts: req.body.store.accounts as AccountHolder[],
            openingBalance: Number(req.body.store.openingBalance ?? 0) || 0,
            transactions: Array.isArray(req.body.store.transactions)
              ? (req.body.store.transactions as LedgerTransaction[])
              : [],
            salaries: Array.isArray(req.body.store.salaries)
              ? (req.body.store.salaries as SalaryRecord[])
              : [],
            lockedMonths: Array.isArray(req.body.store.lockedMonths)
              ? (req.body.store.lockedMonths as string[])
              : [],
          }
        : null;

    const actorCandidate =
      clientStore && req.body?.actor && typeof req.body.actor.id === 'string'
        ? clientStore.accounts.find((a) => a.id === req.body.actor.id) ??
          (req.body.actor as AccountHolder)
        : req.accountUser!;

    const actor = actorCandidate;
    if (actor.role !== 'admin') {
      res.status(403).json({
        error: 'Only Admins (Nitin, Ritika, or added Admins) can run Smart AI ledger commands.',
      });
      return;
    }

    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 4000) : '';
    if (prompt.length < 3) {
      res.status(400).json({ error: 'Describe the entry or change you want Smart AI to make.' });
      return;
    }

    const mode = req.body?.mode === 'single_entry' ? 'single_entry' : 'command';
    const stateless = Boolean(req.body?.stateless) || Boolean(clientStore);
    const autoApply = !stateless && Boolean(req.body?.autoApply) && mode !== 'single_entry';
    const todayIso = new Date().toISOString().slice(0, 10);
    const store = clientStore ? null : readStore();
    const effectiveStore = clientStore ?? {
      accounts: store!.accounts,
      openingBalance: store!.openingBalance,
      transactions: store!.transactions,
      salaries: store!.salaries,
      lockedMonths: store!.lockedMonths,
    };

    try {
      const interpreted = await interpretAccountingCommandWithAi({
        prompt,
        mode,
        store: effectiveStore,
        actor,
        todayIso,
      });

      if (autoApply && store && interpreted.actions.length > 0) {
        const exec = applyAiActions(
          {
            accounts: store.accounts,
            openingBalance: store.openingBalance,
            transactions: store.transactions,
            salaries: store.salaries,
            lockedMonths: store.lockedMonths,
          },
          interpreted.actions,
          actor,
          todayIso,
        );
        store.accounts = exec.nextStore.accounts;
        store.openingBalance = exec.nextStore.openingBalance;
        store.transactions = exec.nextStore.transactions;
        store.salaries = exec.nextStore.salaries;
        appendAuditLog(
          store,
          actor,
          'Smart AI Executed',
          `${exec.applied.map((a) => a.summary).join(' | ')}`,
        );
        writeStore(store);

        res.json({
          ...interpreted,
          autoApplied: true,
          applied: exec.applied,
          warnings: exec.warnings,
          store: {
            accounts: store.accounts,
            openingBalance: store.openingBalance,
            transactions: store.transactions,
            salaries: store.salaries,
            auditLogs: store.auditLogs,
          },
        });
        return;
      }

      res.json({
        ...interpreted,
        autoApplied: false,
      });
    } catch (err) {
      if (err instanceof GeminiApiHttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Unexpected error while running Smart AI.' });
    }
  });

  app.post('/api/ai/apply', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.accountUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Admins can apply Smart AI ledger changes.' });
      return;
    }

    const actions = Array.isArray(req.body?.actions) ? (req.body.actions as AiAction[]) : null;
    if (!actions || actions.length === 0) {
      res.status(400).json({ error: 'Provide at least one AI action to apply.' });
      return;
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const store = readStore();
    const exec = applyAiActions(
      {
        accounts: store.accounts,
        openingBalance: store.openingBalance,
        transactions: store.transactions,
        salaries: store.salaries,
        lockedMonths: store.lockedMonths,
      },
      actions,
      actor,
      todayIso,
    );

    store.accounts = exec.nextStore.accounts;
    store.openingBalance = exec.nextStore.openingBalance;
    store.transactions = exec.nextStore.transactions;
    store.salaries = exec.nextStore.salaries;
    appendAuditLog(
      store,
      actor,
      'Smart AI Applied',
      `Applied ${exec.applied.length} action(s): ${exec.applied.slice(0, 3).map((a) => a.summary).join(' | ')}`,
    );
    writeStore(store);

    res.json({
      applied: exec.applied,
      warnings: exec.warnings,
      store: {
        accounts: store.accounts,
        openingBalance: store.openingBalance,
        transactions: store.transactions,
        salaries: store.salaries,
        auditLogs: store.auditLogs,
      },
    });
  });

  app.post('/api/ai/excel', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const clientStore =
      req.body?.store && Array.isArray(req.body.store.accounts)
        ? {
            accounts: req.body.store.accounts as AccountHolder[],
            openingBalance: Number(req.body.store.openingBalance ?? 0) || 0,
            transactions: Array.isArray(req.body.store.transactions)
              ? (req.body.store.transactions as LedgerTransaction[])
              : [],
            salaries: Array.isArray(req.body.store.salaries)
              ? (req.body.store.salaries as SalaryRecord[])
              : [],
            lockedMonths: Array.isArray(req.body.store.lockedMonths)
              ? (req.body.store.lockedMonths as string[])
              : [],
          }
        : null;

    const actor =
      clientStore && req.body?.actor && typeof req.body.actor.id === 'string'
        ? clientStore.accounts.find((a) => a.id === req.body.actor.id) ??
          (req.body.actor as AccountHolder)
        : req.accountUser!;

    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'Only Admins can use Smart AI to analyze and import Excel sheets.' });
      return;
    }

    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : 'spreadsheet.xlsx';
    const headers = Array.isArray(req.body?.headers)
      ? req.body.headers.map((h: unknown) => String(h))
      : [];
    const rawRows = Array.isArray(req.body?.rows)
      ? (req.body.rows as Record<string, unknown>[])
      : [];

    if (headers.length === 0 || rawRows.length === 0) {
      res.status(400).json({ error: 'Spreadsheet headers and rows are required for AI analysis.' });
      return;
    }

    const stateless = Boolean(req.body?.stateless) || Boolean(clientStore);
    const autoApply = !stateless && Boolean(req.body?.autoApply);
    const todayIso = new Date().toISOString().slice(0, 10);
    const store = clientStore ? null : readStore();
    const effectiveStore = clientStore ?? {
      accounts: store!.accounts,
      openingBalance: store!.openingBalance,
      transactions: store!.transactions,
      salaries: store!.salaries,
      lockedMonths: store!.lockedMonths,
    };

    try {
      const interpreted = await interpretExcelRowsWithAi({
        fileName,
        headers,
        rawRows,
        store: effectiveStore,
        actor,
        todayIso,
      });

      if (autoApply && store && (interpreted.newAccounts.length > 0 || interpreted.rows.length > 0)) {
        const actions: AiAction[] = [
          ...interpreted.newAccounts.map((acc) => ({
            kind: 'create_account' as const,
            name: acc.name,
            designation: acc.designation,
            role: acc.role,
            initialSalary: 0,
          })),
          ...interpreted.rows.map((row) => ({
            kind: 'create_transaction' as const,
            date: row.date,
            accountName: row.accountName,
            type: row.type,
            category: row.category,
            payee: row.payee,
            amount: row.amount,
            paymentMode: row.paymentMode,
            description: row.description,
            isAdjustment: row.isAdjustment,
          })),
        ];

        const exec = applyAiActions(
          {
            accounts: store.accounts,
            openingBalance: store.openingBalance,
            transactions: store.transactions,
            salaries: store.salaries,
            lockedMonths: store.lockedMonths,
          },
          actions,
          actor,
          todayIso,
        );

        store.accounts = exec.nextStore.accounts;
        store.openingBalance = exec.nextStore.openingBalance;
        store.transactions = exec.nextStore.transactions;
        store.salaries = exec.nextStore.salaries;
        appendAuditLog(
          store,
          actor,
          'AI Excel Import',
          `Imported "${fileName}": ${exec.applied.length} accounting update(s) applied.`,
          fileName,
        );
        writeStore(store);

        res.json({
          ...interpreted,
          autoApplied: true,
          applied: exec.applied,
          warnings: exec.warnings,
          store: {
            accounts: store.accounts,
            openingBalance: store.openingBalance,
            transactions: store.transactions,
            salaries: store.salaries,
            auditLogs: store.auditLogs,
          },
        });
        return;
      }

      res.json({
        ...interpreted,
        autoApplied: false,
      });
    } catch (err) {
      if (err instanceof GeminiApiHttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Unexpected error while analyzing Excel sheet with Smart AI.' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Atlas Trails accounting server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Atlas Trails server:', err);
  process.exit(1);
});
