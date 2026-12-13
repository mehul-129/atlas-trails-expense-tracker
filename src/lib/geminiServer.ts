import { GoogleGenAI, Type } from '@google/genai';
import type { AiAction, AtlasStoreSnapshot } from './aiActions.ts';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_MODES,
  type AccountHolder,
  type LedgerEntryType,
  type PaymentMode,
} from './types.ts';

export class GeminiApiHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new GeminiApiHttpError(
      503,
      'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets to enable Smart AI.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function mapGeminiSdkError(err: unknown): GeminiApiHttpError {
  if (err instanceof GeminiApiHttpError) return err;
  const msg = err instanceof Error ? err.message : String(err ?? 'Gemini API request failed.');
  const lower = msg.toLowerCase();
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('401') ||
    lower.includes('403')
  ) {
    return new GeminiApiHttpError(
      403,
      'Gemini API key was rejected or is missing permissions. Please verify GEMINI_API_KEY in Settings > Secrets.',
    );
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return new GeminiApiHttpError(
      429,
      'Gemini AI rate limit reached. Please wait a moment and try again.',
    );
  }
  return new GeminiApiHttpError(502, `Smart AI could not complete the request: ${msg}`);
}

export interface InterpretedCommandResult {
  summary: string;
  explanation: string;
  actions: AiAction[];
}

export async function interpretAccountingCommandWithAi(params: {
  prompt: string;
  mode: 'command' | 'single_entry';
  store: AtlasStoreSnapshot;
  actor: AccountHolder;
  todayIso: string;
}): Promise<InterpretedCommandResult> {
  const ai = getGeminiClient();
  const { prompt, mode, store, actor, todayIso } = params;

  const accountContext = store.accounts.map((a) => ({
    id: a.id,
    name: a.name,
    designation: a.designation,
    role: a.role,
  }));

  const salaryContext = store.salaries.map((s) => ({
    id: s.id,
    employeeName: s.employeeName,
    roleTitle: s.roleTitle,
    currentSalary: s.currentSalary,
  }));

  const recentTxContext = store.transactions.slice(0, 40).map((t) => ({
    id: t.id,
    date: t.date,
    type: t.type,
    accountName: t.accountName,
    payee: t.payee,
    category: t.category,
    amount: t.amount,
    paymentMode: t.paymentMode,
    description: t.description,
  }));

  const systemInstruction = `You are Atlas Trails Smart Accounting AI.
Convert the user's natural language accounting note, receipt text, bank alert, or command into exact structured actions.

Rules:
- Today's date is ${todayIso}. Resolve relative dates like "today", "yesterday", or "Dec 10" into YYYY-MM-DD.
- Entry types for "transactionsToCreate":
  * "taken": Money given by the company to an account holder (advance/float/cash taken). Payee is usually "Atlas Trails Company Account".
  * "given": Money spent or returned by an account holder on behalf of the company (hotel, fuel, cab, vendor payment, reimbursement).
  * "expense": Direct company overhead expense.
  * "revenue": Money received by the company from clients, trip bookings, or refunds.
- Payment modes MUST be one of: ${PAYMENT_MODES.join(', ')}. Map GPay/PhonePe/Paytm -> "UPI", NEFT/IMPS/RTGS/Bank -> "NetBanking", Cash -> "Cash", Card -> "Card / Other".
- Expense categories: ${EXPENSE_CATEGORIES.join(', ')}, "Company Float", "Trip Bookings", "Balance Adjustment".
- Always extract the EXACT numeric "amount" (> 0), specific "payee" (hotel/vendor/client/bank name), meaningful "description", and matched "accountName" for every transaction!
- If the prompt mentions a person who is NOT in existingAccounts and wants to onboard them or log entries for them, add them to "accountsToCreate" and use their exact name in "transactionsToCreate". Otherwise match the closest existing account name, or default to "${actor.name}".
- Only add items to "transactionsToDelete" when explicitly asked to delete an entry whose ID matches "recentTransactions".
- Only set "openingBalanceUpdate" when asked to set/change the company opening cash balance.
- If mode is "single_entry", return at most 1 item in "transactionsToCreate" and leave the other arrays empty.
- Only include non-empty arrays for the actions that actually apply.`;

  const contents = JSON.stringify({
    mode,
    activeAdmin: actor.name,
    openingBalance: store.openingBalance,
    existingAccounts: accountContext,
    existingSalaries: salaryContext,
    recentTransactions: recentTxContext,
    userRequest: prompt,
  });

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING, description: 'Short one-line summary of changes.' },
            explanation: { type: Type.STRING, description: 'Brief reasoning of how the input was parsed.' },
            accountsToCreate: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  designation: { type: Type.STRING },
                  email: { type: Type.STRING },
                  role: { type: Type.STRING, description: 'member or admin' },
                  initialSalary: { type: Type.NUMBER },
                },
                required: ['name', 'designation', 'role', 'initialSalary'],
              },
            },
            openingBalanceUpdate: {
              type: Type.OBJECT,
              properties: {
                shouldUpdate: { type: Type.BOOLEAN },
                openingBalance: { type: Type.NUMBER },
              },
              required: ['shouldUpdate', 'openingBalance'],
            },
            transactionsToCreate: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  date: { type: Type.STRING, description: 'YYYY-MM-DD' },
                  accountName: { type: Type.STRING },
                  type: { type: Type.STRING, description: 'taken, given, expense, or revenue' },
                  category: { type: Type.STRING },
                  payee: { type: Type.STRING },
                  amount: { type: Type.NUMBER },
                  paymentMode: { type: Type.STRING, description: 'UPI, NetBanking, Cash, or Card / Other' },
                  description: { type: Type.STRING },
                  gstRate: { type: Type.NUMBER, description: '0, 5, 12, or 18 if GST is mentioned' },
                  gstMode: { type: Type.STRING, description: 'cgst_sgst or igst' },
                  invoiceNumber: { type: Type.STRING },
                  isAdjustment: { type: Type.BOOLEAN },
                },
                required: [
                  'date',
                  'accountName',
                  'type',
                  'category',
                  'payee',
                  'amount',
                  'paymentMode',
                  'description',
                ],
              },
            },
            transactionsToDelete: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  transactionId: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
                required: ['transactionId', 'reason'],
              },
            },
            salariesToCreate: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  employeeName: { type: Type.STRING },
                  roleTitle: { type: Type.STRING },
                  initialSalary: { type: Type.NUMBER },
                },
                required: ['employeeName', 'roleTitle', 'initialSalary'],
              },
            },
            salariesToRevise: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  employeeName: { type: Type.STRING },
                  direction: { type: Type.STRING, description: 'increment or decrement' },
                  amount: { type: Type.NUMBER },
                  effectiveDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
                  reason: { type: Type.STRING },
                },
                required: ['employeeName', 'direction', 'amount', 'effectiveDate', 'reason'],
              },
            },
          },
          required: ['summary', 'explanation'],
        },
      },
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      throw new GeminiApiHttpError(502, 'Smart AI returned an empty response.');
    }

    const parsed = JSON.parse(rawText) as {
      summary?: string;
      explanation?: string;
      accountsToCreate?: Array<{
        name?: string;
        designation?: string;
        email?: string;
        role?: string;
        initialSalary?: number;
      }>;
      openingBalanceUpdate?: { shouldUpdate?: boolean; openingBalance?: number };
      transactionsToCreate?: Array<{
        date?: string;
        accountName?: string;
        type?: string;
        category?: string;
        payee?: string;
        amount?: number;
        paymentMode?: string;
        description?: string;
        gstRate?: number;
        gstMode?: string;
        invoiceNumber?: string;
        isAdjustment?: boolean;
      }>;
      transactionsToDelete?: Array<{ transactionId?: string; reason?: string }>;
      salariesToCreate?: Array<{
        employeeName?: string;
        roleTitle?: string;
        initialSalary?: number;
      }>;
      salariesToRevise?: Array<{
        employeeName?: string;
        direction?: string;
        amount?: number;
        effectiveDate?: string;
        reason?: string;
      }>;
    };

    const actions: AiAction[] = [];

    for (const acc of parsed.accountsToCreate ?? []) {
      if (acc.name && acc.name.trim().length >= 2) {
        actions.push({
          kind: 'create_account',
          name: acc.name.trim(),
          designation: (acc.designation ?? 'Account Holder').trim() || 'Account Holder',
          email: acc.email?.trim() || undefined,
          role: acc.role === 'admin' ? 'admin' : 'member',
          initialSalary: typeof acc.initialSalary === 'number' ? acc.initialSalary : 0,
        });
      }
    }

    if (
      parsed.openingBalanceUpdate?.shouldUpdate &&
      typeof parsed.openingBalanceUpdate.openingBalance === 'number'
    ) {
      actions.push({
        kind: 'update_opening_balance',
        openingBalance: parsed.openingBalanceUpdate.openingBalance,
      });
    }

    for (const tx of parsed.transactionsToCreate ?? []) {
      const gstRate =
        tx.gstRate === 5 || tx.gstRate === 12 || tx.gstRate === 18 ? tx.gstRate : 0;
      actions.push({
        kind: 'create_transaction',
        date: String(tx.date ?? todayIso),
        accountName: String(tx.accountName ?? actor.name),
        type: (['taken', 'given', 'expense', 'revenue'].includes(String(tx.type))
          ? String(tx.type)
          : 'given') as LedgerEntryType,
        category: String(tx.category ?? 'Office & Admin'),
        payee: String(tx.payee ?? 'General Vendor'),
        amount: Number(tx.amount ?? 0),
        paymentMode: (PAYMENT_MODES.includes(tx.paymentMode as PaymentMode)
          ? tx.paymentMode
          : 'UPI') as PaymentMode,
        description: String(tx.description ?? ''),
        gstRate,
        gstMode: tx.gstMode === 'igst' ? 'igst' : 'cgst_sgst',
        invoiceNumber: tx.invoiceNumber?.trim() || undefined,
        isAdjustment: Boolean(tx.isAdjustment),
      });
    }

    for (const del of parsed.transactionsToDelete ?? []) {
      if (del.transactionId) {
        actions.push({
          kind: 'delete_transaction',
          transactionId: del.transactionId,
          reason: del.reason || 'Deleted via Smart AI',
        });
      }
    }

    for (const sal of parsed.salariesToCreate ?? []) {
      if (sal.employeeName) {
        actions.push({
          kind: 'create_salary',
          employeeName: sal.employeeName,
          roleTitle: sal.roleTitle || 'Staff Member',
          initialSalary: Number(sal.initialSalary ?? 0),
        });
      }
    }

    for (const rev of parsed.salariesToRevise ?? []) {
      if (rev.employeeName) {
        actions.push({
          kind: 'revise_salary',
          employeeName: rev.employeeName,
          direction: rev.direction === 'decrement' ? 'decrement' : 'increment',
          amount: Number(rev.amount ?? 0),
          effectiveDate: String(rev.effectiveDate ?? todayIso),
          reason: rev.reason || 'Salary revision via Smart AI',
        });
      }
    }

    return {
      summary: parsed.summary?.trim() || 'Analyzed request.',
      explanation: parsed.explanation?.trim() || '',
      actions,
    };
  } catch (err) {
    throw mapGeminiSdkError(err);
  }
}

export interface InterpretedExcelRow {
  rowNumber: number;
  date: string;
  accountName: string;
  type: LedgerEntryType;
  paymentMode: PaymentMode;
  payee: string;
  category: string;
  amount: number;
  description: string;
  isAdjustment: boolean;
}

export interface InterpretedExcelResult {
  sheetSummary: string;
  newAccounts: Array<{
    name: string;
    designation: string;
    role: 'admin' | 'member';
  }>;
  rows: InterpretedExcelRow[];
  skippedRows: Array<{
    rowNumber: number;
    reason: string;
  }>;
}

export async function interpretExcelRowsWithAi(params: {
  fileName: string;
  headers: string[];
  rawRows: Record<string, unknown>[];
  store: AtlasStoreSnapshot;
  actor: AccountHolder;
  todayIso: string;
}): Promise<InterpretedExcelResult> {
  const ai = getGeminiClient();
  const { fileName, headers, rawRows, store, actor, todayIso } = params;

  const numberedRows = rawRows.slice(0, 120).map((row, idx) => ({
    rowNumber: idx + 1,
    data: row,
  }));

  const systemInstruction = `You are Atlas Trails Smart Excel Accounting AI.
Read ANY uploaded Excel or CSV spreadsheet (regardless of messy headers, Debit/Credit columns, narration strings, Excel serial dates, DD/MM/YYYY dates, or shorthand payment modes) and convert every valid financial row into normalized Atlas Trails accounting records.

Rules:
- Today's date is ${todayIso}.
- Existing company accounts: ${store.accounts.map((a) => `${a.name} (${a.designation})`).join(', ')}.
- If a row clearly names a new company member/person who is NOT in existing accounts, include them in "newAccounts" (once per unique name, role: "member") and use that exact name in "accountName" so the app can onboard them automatically. If a row has no person/staff specified (e.g. direct bank expense or client revenue), assign "accountName" to "${actor.name}".
- Entry types:
  * "taken": money given by company to a member / advance / float / withdrawal for staff.
  * "given": money spent or returned by a member for company work (fuel, hotel, food, vendor, cab, ticket, permit).
  * "expense": direct company overhead or office expense.
  * "revenue": money received by company from clients / trip bookings / refunds received / credit inflow.
- Payment mode MUST be one of: ${PAYMENT_MODES.join(', ')}. Map GPay/PhonePe/Paytm/QR -> "UPI", NEFT/RTGS/IMPS/Bank/Transfer -> "NetBanking", Cash/Petty Cash -> "Cash", Credit/Debit Card -> "Card / Other".
- Category options: ${EXPENSE_CATEGORIES.join(', ')}, "Company Float", "Trip Bookings", "Balance Adjustment".
- Amount must always be a positive number (> 0). If the sheet has separate Debit/Credit or Inflow/Outflow columns, infer type + positive amount accurately.
- Skip blank lines, grand total/subtotal summary rows, or invalid rows by listing them in "skippedRows" with a clear reason.
- Handle Excel serial date numbers (days since 1899-12-30) or text dates into YYYY-MM-DD.`;

  const contents = JSON.stringify({
    fileName,
    headers,
    rows: numberedRows,
  });

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            sheetSummary: { type: Type.STRING },
            newAccounts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  designation: { type: Type.STRING },
                  role: { type: Type.STRING },
                },
                required: ['name', 'designation'],
              },
            },
            rows: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  rowNumber: { type: Type.INTEGER },
                  date: { type: Type.STRING },
                  accountName: { type: Type.STRING },
                  type: { type: Type.STRING },
                  paymentMode: { type: Type.STRING },
                  payee: { type: Type.STRING },
                  category: { type: Type.STRING },
                  amount: { type: Type.NUMBER },
                  description: { type: Type.STRING },
                  isAdjustment: { type: Type.BOOLEAN },
                },
                required: [
                  'rowNumber',
                  'date',
                  'accountName',
                  'type',
                  'paymentMode',
                  'payee',
                  'category',
                  'amount',
                  'description',
                ],
              },
            },
            skippedRows: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  rowNumber: { type: Type.INTEGER },
                  reason: { type: Type.STRING },
                },
                required: ['rowNumber', 'reason'],
              },
            },
          },
          required: ['sheetSummary', 'newAccounts', 'rows', 'skippedRows'],
        },
      },
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      throw new GeminiApiHttpError(502, 'Smart AI returned an empty analysis for this Excel file.');
    }

    const parsed = JSON.parse(rawText) as {
      sheetSummary?: string;
      newAccounts?: Array<{ name?: string; designation?: string; role?: string }>;
      rows?: Array<Partial<InterpretedExcelRow>>;
      skippedRows?: Array<{ rowNumber?: number; reason?: string }>;
    };

    const validTypes: LedgerEntryType[] = ['taken', 'given', 'expense', 'revenue'];

    return {
      sheetSummary: parsed.sheetSummary?.trim() || `Analyzed ${numberedRows.length} rows from ${fileName}.`,
      newAccounts: (parsed.newAccounts ?? [])
        .filter((a) => typeof a.name === 'string' && a.name.trim().length >= 2)
        .map((a) => ({
          name: String(a.name).trim(),
          designation: String(a.designation ?? 'Account Holder').trim() || 'Account Holder',
          role: a.role === 'admin' ? 'admin' : 'member',
        })),
      rows: (parsed.rows ?? [])
        .filter((r) => typeof r.amount === 'number' && Number.isFinite(r.amount) && r.amount > 0)
        .map((r, idx) => ({
          rowNumber: typeof r.rowNumber === 'number' ? r.rowNumber : idx + 1,
          date: /^\d{4}-\d{2}-\d{2}$/.test(String(r.date ?? '')) ? String(r.date) : todayIso,
          accountName: String(r.accountName ?? actor.name).trim() || actor.name,
          type: validTypes.includes(r.type as LedgerEntryType)
            ? (r.type as LedgerEntryType)
            : 'given',
          paymentMode: PAYMENT_MODES.includes(r.paymentMode as PaymentMode)
            ? (r.paymentMode as PaymentMode)
            : 'UPI',
          payee: String(r.payee ?? 'General Vendor').trim() || 'General Vendor',
          category: String(r.category ?? 'Office & Misc.').trim() || 'Office & Misc.',
          amount: Math.round(Number(r.amount) * 100) / 100,
          description: String(r.description ?? '').trim() || 'Imported via Smart AI',
          isAdjustment: Boolean(r.isAdjustment),
        })),
      skippedRows: (parsed.skippedRows ?? []).map((s, idx) => ({
        rowNumber: typeof s.rowNumber === 'number' ? s.rowNumber : idx + 1,
        reason: String(s.reason ?? 'Skipped non-transaction row'),
      })),
    };
  } catch (err) {
    throw mapGeminiSdkError(err);
  }
}
