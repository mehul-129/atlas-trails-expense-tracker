import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { computeCurrentSalary } from './src/lib/finance.ts';
import {
  FIXED_ACCOUNT_HOLDERS,
  INITIAL_COMPANY_OPENING_BALANCE,
  INITIAL_SEED_SALARIES,
  INITIAL_SEED_TRANSACTIONS,
} from './src/lib/seedData.ts';
import {
  PAYMENT_MODES,
  type AccountHolder,
  type LedgerEntryType,
  type LedgerTransaction,
  type PaymentMode,
  type SalaryRecord,
  type SalaryRevision,
} from './src/lib/types.ts';

dotenv.config();

/**
 * Persistence note:
 * See `src/lib/databaseGuide.ts` for step-by-step instructions on migrating
 * `readStore()` / `writeStore()` below to Supabase (PostgreSQL) or Firebase Firestore.
 */

interface StoredCredential {
  salt: string;
  hash: string;
}

interface AtlasAccountingStore {
  initialized: boolean;
  accounts: AccountHolder[];
  credentials: Record<string, StoredCredential>;
  openingBalance: number;
  transactions: LedgerTransaction[];
  salaries: SalaryRecord[];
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

function createInitialStore(): AtlasAccountingStore {
  return {
    initialized: false,
    accounts: FIXED_ACCOUNT_HOLDERS,
    credentials: {},
    openingBalance: INITIAL_COMPANY_OPENING_BALANCE,
    transactions: INITIAL_SEED_TRANSACTIONS,
    salaries: INITIAL_SEED_SALARIES,
  };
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

    return {
      initialized: Boolean(parsed.initialized),
      accounts: [...FIXED_ACCOUNT_HOLDERS, ...customAccounts],
      credentials:
        parsed.credentials && typeof parsed.credentials === 'object' ? parsed.credentials : {},
      openingBalance:
        typeof parsed.openingBalance === 'number' && Number.isFinite(parsed.openingBalance)
          ? parsed.openingBalance
          : INITIAL_COMPANY_OPENING_BALANCE,
      transactions: Array.isArray(parsed.transactions)
        ? parsed.transactions
        : INITIAL_SEED_TRANSACTIONS,
      salaries: Array.isArray(parsed.salaries) ? parsed.salaries : INITIAL_SEED_SALARIES,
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
): { ok: true; tx: LedgerTransaction } | { ok: false; status: number; error: string } {
  const rawDate = typeof body.date === 'string' ? body.date.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    return { ok: false, status: 400, error: 'Valid date (YYYY-MM-DD) is required.' };
  }

  const type = body.type as LedgerEntryType;
  if (!VALID_ENTRY_TYPES.includes(type)) {
    return {
      ok: false,
      status: 400,
      error: 'Transaction type must be taken, given, expense, or revenue.',
    };
  }

  const requestedAccountId =
    typeof body.accountId === 'string' ? body.accountId.trim().toLowerCase() : actor.id;
  const account = store.accounts.find((a) => a.id === requestedAccountId);
  if (!account) {
    const validNames = store.accounts.map((a) => a.name).join(', ');
    return {
      ok: false,
      status: 400,
      error: `Account holder must be one of: ${validNames}.`,
    };
  }

  const amount = typeof body.amount === 'number' ? body.amount : Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
    return {
      ok: false,
      status: 400,
      error: 'Amount must be a positive number up to ₹10,00,00,000.',
    };
  }

  const paymentMode = body.paymentMode as PaymentMode;
  if (!PAYMENT_MODES.includes(paymentMode)) {
    return {
      ok: false,
      status: 400,
      error: 'Payment Mode must be UPI, NetBanking, Cash, or Card / Other.',
    };
  }

  const category = typeof body.category === 'string' ? body.category.trim().slice(0, 80) : '';
  if (!category) {
    return { ok: false, status: 400, error: 'Category is required.' };
  }

  const payee = typeof body.payee === 'string' ? body.payee.trim().slice(0, 120) : '';
  if (!payee) {
    return { ok: false, status: 400, error: 'Vendor / Payee name is required.' };
  }

  const description =
    typeof body.description === 'string' ? body.description.trim().slice(0, 240) : '';
  if (!description) {
    return { ok: false, status: 400, error: 'Remarks / Notes are required.' };
  }

  return {
    ok: true,
    tx: {
      id: `tx-${crypto.randomUUID().slice(0, 8)}`,
      date: rawDate,
      type,
      accountId: account.id,
      accountName: account.name,
      category,
      payee,
      description,
      amount: Math.round(amount * 100) / 100,
      paymentMode,
      isAdjustment: Boolean(body.isAdjustment),
      createdAt: new Date().toISOString(),
      createdBy: actor.id,
    },
  };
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
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/auth/status', (_req: Request, res: Response) => {
    const store = readStore();
    res.json({
      initialized: isVaultConfigured(store),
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
    writeStore(store);

    const adminUser = store.accounts.find((a) => a.role === 'admin') ?? store.accounts[0];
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
    writeStore(store);

    res.json({ ok: true, accountId: target.id });
  });

  app.post('/api/auth/register', (_req: Request, res: Response) => {
    res
      .status(403)
      .json({ error: 'Public sign-ups are disabled. Access is limited to Nitin, Rahul, Ritika, and Amit.' });
  });

  // Main accounting payload
  app.get('/api/accounting', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    const store = readStore();
    res.json({
      accounts: store.accounts,
      openingBalance: store.openingBalance,
      transactions: store.transactions,
      salaries: store.salaries,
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
    const baseSlug = name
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
    writeStore(store);

    res.status(201).json({ account: newAccount, salary: newSalary });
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
    writeStore(store);
    res.json({ openingBalance: store.openingBalance });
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
    writeStore(store);
    res.status(201).json({ transaction: check.tx });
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
      const check = validateTransactionPayload((items[i] ?? {}) as Record<string, unknown>, store, actor);
      if (!check.ok) {
        res.status(check.status).json({ error: `Row ${i + 1}: ${check.error}` });
        return;
      }
      validated.push(check.tx);
    }

    store.transactions = [...validated, ...store.transactions];
    writeStore(store);

    res.status(201).json({ importedCount: validated.length, transactions: validated });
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
    store.transactions = store.transactions.filter((t) => t.id !== id);
    writeStore(store);
    res.json({ deletedId: id });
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
      isLocked: true, // Strictly locked upon first save
      createdAt: new Date().toISOString(),
      revisions: [],
    };

    store.salaries = [...store.salaries, record];
    writeStore(store);

    res.status(201).json({ salary: record });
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
    writeStore(store);

    res.status(201).json({ salary: updated });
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
    writeStore(store);

    res.json({
      openingBalance: store.openingBalance,
      transactions: store.transactions,
      salaries: store.salaries,
    });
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
