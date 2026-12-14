import {
  normalizeCategoryLoose,
  normalizeIsoDateLoose,
  normalizePaymentModeLoose,
  type AiAction,
  type AtlasStoreSnapshot,
} from './aiActions.ts';
import type {
  AccountHolder,
  GstMode,
  GstRate,
  LedgerEntryType,
  PaymentMode,
} from './types.ts';

export interface InterpretedCommandResult {
  summary: string;
  explanation: string;
  actions: AiAction[];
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

export interface AiExcelInterpretResult {
  sheetSummary: string;
  newAccounts: Array<{
    name: string;
    role: 'admin' | 'member';
  }>;
  rows: InterpretedExcelRow[];
  skippedRows: Array<{
    rowNumber: number;
    reason: string;
  }>;
}

const MONTH_INDEX: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function addDaysIso(baseIso: string, deltaDays: number): string {
  const parts = baseIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return baseIso;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 90000) return null;
  const epochMs = Date.UTC(1899, 11, 30);
  const dt = new Date(epochMs + Math.round(serial) * 86400000);
  return dt.toISOString().slice(0, 10);
}

export function parseSmartDate(raw: unknown, todayIso: string): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return excelSerialToIso(raw) ?? todayIso;
  }
  const text = String(raw ?? '').trim();
  if (!text) return todayIso;

  if (/^\d{5}(\.\d+)?$/.test(text)) {
    const serialIso = excelSerialToIso(Number(text));
    if (serialIso) return serialIso;
  }

  const lower = text.toLowerCase();
  if (/\byesterday\b/.test(lower)) return addDaysIso(todayIso, -1);
  if (/\btomorrow\b/.test(lower)) return addDaysIso(todayIso, 1);
  if (/\btoday\b/.test(lower)) return todayIso;

  const isoMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];

  const dmyMatch = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/);
  if (dmyMatch) {
    const year = dmyMatch[3].length === 2 ? `20${dmyMatch[3]}` : dmyMatch[3];
    const month = dmyMatch[2].padStart(2, '0');
    const day = dmyMatch[1].padStart(2, '0');
    if (Number(month) >= 1 && Number(month) <= 12 && Number(day) >= 1 && Number(day) <= 31) {
      return `${year}-${month}-${day}`;
    }
  }

  const refYear = todayIso.slice(0, 4);
  const monDay = lower.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:,?\s*(\d{4}))?\b/,
  );
  if (monDay) {
    const m = MONTH_INDEX[monDay[1]];
    const d = monDay[2].padStart(2, '0');
    const y = monDay[3] ?? refYear;
    return `${y}-${String(m).padStart(2, '0')}-${d}`;
  }

  const dayMon = lower.match(
    /\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(\d{4}))?\b/,
  );
  if (dayMon) {
    const m = MONTH_INDEX[dayMon[2]];
    const d = dayMon[1].padStart(2, '0');
    const y = dayMon[3] ?? refYear;
    return `${y}-${String(m).padStart(2, '0')}-${d}`;
  }

  return normalizeIsoDateLoose(text, todayIso);
}

export function parseSmartAmount(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    const rounded = Math.round(Math.abs(raw) * 100) / 100;
    return rounded > 0 ? rounded : null;
  }
  const s = String(raw ?? '').trim();
  if (!s) return null;

  // Ignore invoice/booking numbers or dates
  const cleaned = s
    .replace(/(?:rs\.?|inr|₹)/gi, ' ')
    .replace(/,/g, '')
    .trim();

  const lakhMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*(?:lac|lakh|lakhs)\b/i);
  if (lakhMatch) {
    const val = Math.round(Number(lakhMatch[1]) * 100000 * 100) / 100;
    return val > 0 ? val : null;
  }

  const kMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*k\b/i);
  if (kMatch) {
    const val = Math.round(Number(kMatch[1]) * 1000 * 100) / 100;
    return val > 0 ? val : null;
  }

  // Strip YYYY-MM-DD / DD-MM-YYYY / #id / % rates before extracting currency numbers
  const stripped = cleaned
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g, ' ')
    .replace(/#[a-z0-9-]+/gi, ' ')
    .replace(/\b\d+(?:\.\d+)?%/g, ' ');

  const numMatches = [...stripped.matchAll(/(?:^|[^\d.])(\d+(?:\.\d{1,2})?)(?=[^\d.]|$)/g)];
  if (numMatches.length === 0) return null;

  const candidates = numMatches
    .map((m) => Number(m[1]))
    .filter((n) => Number.isFinite(n) && n > 0 && n <= 1000000000);
  if (candidates.length === 0) return null;

  return Math.round(candidates[0] * 100) / 100;
}

function inferCategoryFromText(text: string, type: LedgerEntryType): string {
  const lower = text.toLowerCase();
  if (type === 'revenue') {
    if (lower.includes('refund')) return 'Client Refund / Credit';
    return 'Tour Packages Revenue';
  }
  if (type === 'taken') {
    if (lower.includes('settle') || lower.includes('reimburse')) return 'Balance Adjustment';
    return 'Company Float';
  }
  if (/(hotel|stay|lodge|resort|room|homestay|camp|tent)/.test(lower)) return 'Hotel & Stay';
  if (/(diesel|petrol|fuel|cab|taxi|tempo|suv|flight|train|bus|toll|transport)/.test(lower)) {
    return 'Travel & Transport';
  }
  if (/(food|meal|dinner|lunch|breakfast|cafe|catering|tea|snack)/.test(lower)) {
    return 'Food & Catering';
  }
  if (/(permit|ticket|pass|entry fee|safari|monastery)/.test(lower)) return 'Permits & Tickets';
  if (/(guide|captain|vendor|porter|driver|operator)/.test(lower)) {
    return 'Vendor / Guide Payments';
  }
  if (/(ad|ads|meta|google ads|marketing|reel|promo)/.test(lower)) return 'Marketing';
  if (/(salary|payroll|wage|stipend)/.test(lower)) return 'Salaries & Wages';
  if (/(settle|adjust)/.test(lower)) return 'Balance Adjustment';
  return 'Office & Admin';
}

function inferTypeFromText(text: string): LedgerEntryType {
  const lower = text.toLowerCase();
  if (
    /(received\s+from|client\s+booking|client\s+payment|booking\s+inflow|package\s+payment|revenue|income|guest\s+paid|deposit\s+received)/.test(
      lower,
    )
  ) {
    return 'revenue';
  }
  if (
    /(took|taken|advance|float|withdrew|borrowed|cash\s+taken|reimbursement\s+paid)/.test(lower)
  ) {
    return 'taken';
  }
  if (/(direct\s+expense|company\s+expense|office\s+rent|subscription|software|utility)/.test(lower)) {
    return 'expense';
  }
  return 'given';
}

function inferPaymentModeFromText(text: string): PaymentMode {
  const lower = text.toLowerCase();
  if (/(gpay|google pay|phonepe|paytm|bhim|upi|\bqr\b)/.test(lower)) return 'UPI';
  if (/(netbanking|net banking|neft|rtgs|imps|bank transfer|hdfc|icici|sbi|axis|transfer)/.test(lower)) {
    return 'NetBanking';
  }
  if (/(petty cash|\bcash\b)/.test(lower)) return 'Cash';
  if (/(credit card|debit card|visa|mastercard|\bcard\b)/.test(lower)) return 'Card / Other';
  return 'UPI';
}

function extractPayeeFromText(text: string, type: LedgerEntryType): string {
  if (type === 'taken') {
    if (/(bank|hdfc|icici|sbi|company account)/i.test(text)) {
      return 'Atlas Trails Company Account';
    }
    return 'Atlas Trails Company Account';
  }

  const atMatch = text.match(
    /\b(?:at|to|from)\s+([A-Z0-9][A-Za-z0-9&'.,#\- ]{1,55}?)(?=\s+(?:for|via|on|by|using|today|yesterday|with)\b|[,.;]|$)/,
  );
  if (atMatch && atMatch[1].trim().length >= 2) {
    const candidate = atMatch[1].trim();
    if (!/^(?:upi|gpay|phonepe|paytm|cash|netbanking|neft|card)$/i.test(candidate)) {
      return candidate.slice(0, 120);
    }
  }

  const clientMatch = text.match(/(client\s+booking\s*#?[a-z0-9-]+)/i);
  if (clientMatch) return clientMatch[1].trim();

  if (type === 'revenue') return 'Client Booking Receipt';
  return 'General Vendor';
}

function findMentionedAccount(text: string, knownAccounts: AccountHolder[]): AccountHolder | undefined {
  const lower = text.toLowerCase();
  let best: { acc: AccountHolder; idx: number } | undefined;
  for (const acc of knownAccounts) {
    const escaped = acc.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}\\b`, 'i');
    const m = lower.match(re);
    if (m && typeof m.index === 'number') {
      if (!best || m.index < best.idx) {
        best = { acc, idx: m.index };
      }
    }
  }
  return best?.acc;
}

function splitPromptClauses(prompt: string): string[] {
  const rawChunks = prompt
    .split(
      /(?:[\n;]+|,\s*(?:(?:and|then)\s+)?(?=(?:set|add|create|open|onboard|log|record|delete|remove|revise|increment|decrement|received|paid|spent|update|[A-Z][a-z]+\s+(?:spent|paid|took|received))\b)|\s+(?:and|then)\s+(?=[A-Z0-9₹]|set\b|add\b|create\b|log\b|record\b|delete\b|remove\b|revise\b|increment\b|decrement\b|received\b|paid\b|spent\b))/gi,
    )
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return rawChunks.length > 0 ? rawChunks : [prompt.trim()];
}

function parseGstFromText(text: string): { gstRate: GstRate; gstMode: GstMode } {
  const lower = text.toLowerCase();
  let gstRate: GstRate = 0;
  if (/\b18\s*%/.test(lower)) gstRate = 18;
  else if (/\b12\s*%/.test(lower)) gstRate = 12;
  else if (/\b5\s*%/.test(lower)) gstRate = 5;
  const gstMode: GstMode = lower.includes('igst') ? 'igst' : 'cgst_sgst';
  return { gstRate, gstMode };
}

export function smartInterpretCommand(params: {
  prompt: string;
  mode: 'command' | 'single_entry';
  store: AtlasStoreSnapshot;
  actor: AccountHolder;
  todayIso: string;
}): InterpretedCommandResult {
  const { prompt, mode, store, actor, todayIso } = params;
  const trimmed = prompt.trim();
  if (!trimmed) {
    return {
      summary: 'No instruction provided.',
      explanation: 'Enter an accounting instruction or note.',
      actions: [],
    };
  }

  const clauses = mode === 'single_entry' ? [trimmed] : splitPromptClauses(trimmed);
  const actions: AiAction[] = [];
  const virtualAccounts: AccountHolder[] = [...store.accounts];

  for (const clause of clauses) {
    const lower = clause.toLowerCase();

    // 1. Opening balance update
    if (
      mode === 'command' &&
      /(?:opening\s+(?:cash\s+)?balance|opening\s+capital)/.test(lower)
    ) {
      const amt = parseSmartAmount(clause);
      if (amt !== null && amt >= 0) {
        actions.push({ kind: 'update_opening_balance', openingBalance: amt });
        continue;
      }
    }

    // 2. Delete transaction
    if (
      mode === 'command' &&
      /\b(?:delete|remove|cancel)\b/.test(lower) &&
      /\b(?:entry|transaction|voucher|tx)\b/.test(lower)
    ) {
      const idMatch = clause.match(/\b(tx-[a-z0-9_-]+)\b/i);
      const matchedTx =
        (idMatch && store.transactions.find((t) => t.id.toLowerCase() === idMatch[1].toLowerCase())) ||
        store.transactions.find((t) => lower.includes(t.payee.toLowerCase()));
      if (matchedTx) {
        actions.push({
          kind: 'delete_transaction',
          transactionId: matchedTx.id,
          reason: 'Removed via Smart AI command',
        });
        continue;
      }
    }

    // 3. Create account
    if (
      mode === 'command' &&
      /\b(?:add|create|open|onboard)\b/.test(lower) &&
      /\baccount\b/.test(lower)
    ) {
      const nameMatch =
        clause.match(/\baccount\s+for\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)/) ||
        clause.match(/\b(?:add|create|onboard)\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)(?:\s+(?:as|with|account))?/);
      const candidateName = nameMatch?.[1]?.trim();
      if (candidateName && candidateName.length >= 2) {
        const cleanName = candidateName
          .replace(/\b(?:admin|member|account|company|new)\b/gi, '')
          .trim();
        if (cleanName.length >= 2) {
          const role = /\bas\s+admin\b|\badmin\s+account\b/i.test(lower) ? 'admin' : 'member';
          const salMatch = clause.match(/salary\s+(?:of\s+|at\s+)?(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d+)?)/i);
          const initialSalary = salMatch ? Number(salMatch[1].replace(/,/g, '')) || 0 : 0;

          actions.push({
            kind: 'create_account',
            name: cleanName,
            role,
            initialSalary,
          });
          virtualAccounts.push({
            id: cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            name: cleanName,
            username: cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            email: `${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}@atlastrails.in`,
            role,
          });
          continue;
        }
      }
    }

    // 4. Salary revision or lock
    if (
      mode === 'command' &&
      /\bsalary\b/.test(lower) &&
      /\b(?:increment|decrement|revise|upgrade|increase|decrease|raise|cut)\b/.test(lower)
    ) {
      const amt = parseSmartAmount(clause);
      const matchedSal = store.salaries.find((s) =>
        lower.includes(s.employeeName.toLowerCase()),
      );
      if (amt && amt > 0 && matchedSal) {
        const direction = /\b(?:decrement|decrease|cut|reduce)\b/.test(lower)
          ? 'decrement'
          : 'increment';
        actions.push({
          kind: 'revise_salary',
          employeeName: matchedSal.employeeName,
          direction,
          amount: amt,
          effectiveDate: parseSmartDate(clause, todayIso),
          reason: clause.slice(0, 120),
        });
        continue;
      }
    }

    if (
      mode === 'command' &&
      /\b(?:lock|set|create|add)\b/.test(lower) &&
      /\bsalary\b/.test(lower)
    ) {
      const amt = parseSmartAmount(clause);
      const empMatch = clause.match(/\bfor\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)/);
      if (amt !== null && empMatch?.[1]) {
        actions.push({
          kind: 'create_salary',
          employeeName: empMatch[1].trim(),
          roleTitle: 'Staff',
          initialSalary: amt,
        });
        continue;
      }
    }

    // 5. Transaction extraction
    const amount = parseSmartAmount(clause);
    if (amount !== null && amount > 0) {
      const type = inferTypeFromText(clause);
      const matchedAcc = findMentionedAccount(clause, virtualAccounts) ?? actor;
      const paymentMode = inferPaymentModeFromText(clause);
      const category = inferCategoryFromText(clause, type);
      const payee = extractPayeeFromText(clause, type);
      const date = parseSmartDate(clause, todayIso);
      const { gstRate, gstMode } = parseGstFromText(clause);
      const invMatch = clause.match(/(?:inv(?:oice)?\s*#?|#)([A-Za-z0-9-]{2,20})/i);

      actions.push({
        kind: 'create_transaction',
        date,
        accountName: matchedAcc.name,
        type,
        category,
        payee,
        amount,
        paymentMode,
        description: clause.slice(0, 220),
        gstRate,
        gstMode,
        invoiceNumber: invMatch ? invMatch[1] : undefined,
      });
    }
  }

  const finalActions =
    mode === 'single_entry'
      ? actions.filter((a) => a.kind === 'create_transaction').slice(0, 1)
      : actions;

  return {
    summary:
      finalActions.length > 0
        ? `Prepared ${finalActions.length} ledger update${finalActions.length === 1 ? '' : 's'}.`
        : 'No structured actions detected.',
    explanation:
      finalActions.length > 0
        ? 'Parsed amounts, dates, payment modes, categories, and account holders locally without a server.'
        : 'Include an INR amount, person, or action keyword (e.g. "Rahul spent ₹4,500 via UPI at Kaza Lodge").',
    actions: finalActions,
  };
}

function pickCell(row: Record<string, unknown>, patterns: RegExp[]): unknown {
  const entries = Object.entries(row);
  for (const pat of patterns) {
    const found = entries.find(([k]) => pat.test(k.trim().toLowerCase()));
    if (found && String(found[1] ?? '').trim() !== '') {
      return found[1];
    }
  }
  return '';
}

function cleanPersonCandidate(raw: string): string {
  const s = raw.trim().replace(/\s+/g, ' ');
  if (!s) return '';
  if (/^(company|atlas trails|office|general|self|n\/a|na|-|—|none)$/i.test(s)) return '';
  if (/^\d+$/.test(s)) return '';
  return s.slice(0, 50);
}

export function smartInterpretExcelRows(params: {
  fileName: string;
  headers: string[];
  rawRows: Record<string, unknown>[];
  store: AtlasStoreSnapshot;
  actor: AccountHolder;
  todayIso: string;
}): AiExcelInterpretResult {
  const { fileName, rawRows, store, actor, todayIso } = params;
  const knownByName = new Map<string, AccountHolder>();
  for (const acc of store.accounts) {
    knownByName.set(acc.name.toLowerCase(), acc);
    knownByName.set(acc.id.toLowerCase(), acc);
  }

  const newAccountsMap = new Map<string, { name: string; role: 'admin' | 'member' }>();
  const rows: InterpretedExcelRow[] = [];
  const skippedRows: Array<{ rowNumber: number; reason: string }> = [];

  rawRows.slice(0, 500).forEach((row, idx) => {
    const rowNumber = idx + 1;
    const allValues = Object.values(row)
      .map((v) => String(v ?? '').trim())
      .filter(Boolean);

    if (allValues.length === 0) {
      skippedRows.push({ rowNumber, reason: 'Blank row' });
      return;
    }

    const joined = allValues.join(' ').toLowerCase();
    if (/^(?:total|grand\s*total|sub\s*total|closing\s+balance|opening\s+balance)\b/.test(joined)) {
      skippedRows.push({ rowNumber, reason: 'Summary / total row' });
      return;
    }

    const rawDate = pickCell(row, [/date/, /txn.*date/, /day/, /time/]);
    const rawPerson = String(
      pickCell(row, [/person/, /member/, /account/, /staff/, /employee/, /holder/, /name/]) ?? '',
    );
    const rawType = String(pickCell(row, [/type/, /kind/, /flow/, /dr\/cr/, /nature/]) ?? '');
    const rawMode = String(pickCell(row, [/mode/, /payment/, /method/, /via/, /channel/]) ?? '');
    const rawPayee = String(
      pickCell(row, [/payee/, /where/, /vendor/, /party/, /merchant/, /client/, /paid\s*to/]) ?? '',
    );
    const rawCategory = String(pickCell(row, [/category/, /head/, /group/]) ?? '');
    const rawRemarks = String(
      pickCell(row, [/remark/, /note/, /desc/, /narration/, /memo/, /detail/]) ?? '',
    );

    const rawAmountCell = pickCell(row, [/^amount$/, /amount/, /\binr\b/, /\brs\b/, /total/, /value/]);
    const rawDebitCell = pickCell(row, [/debit/, /outflow/, /dr\b/, /withdrawal/, /spent/]);
    const rawCreditCell = pickCell(row, [/credit/, /inflow/, /cr\b/, /deposit/, /received/]);

    let amount = parseSmartAmount(rawAmountCell);
    let inferredDirectionHint: LedgerEntryType | null = null;

    if (amount === null) {
      const debitAmt = parseSmartAmount(rawDebitCell);
      const creditAmt = parseSmartAmount(rawCreditCell);
      if (creditAmt && (!debitAmt || creditAmt > debitAmt)) {
        amount = creditAmt;
        inferredDirectionHint = 'revenue';
      } else if (debitAmt) {
        amount = debitAmt;
        inferredDirectionHint = 'given';
      }
    }

    if (amount === null || amount <= 0) {
      skippedRows.push({ rowNumber, reason: 'Missing or zero amount' });
      return;
    }

    const contextText = `${rawType} ${rawPayee} ${rawCategory} ${rawRemarks}`.trim();
    const tLower = rawType.toLowerCase();

    let type: LedgerEntryType = inferredDirectionHint ?? 'given';
    if (/(taken|advance|float|withdraw)/.test(tLower)) type = 'taken';
    else if (/(revenue|income|receipt|booking|credit|inflow|received)/.test(tLower)) type = 'revenue';
    else if (/(direct.*exp|company.*exp|overhead)/.test(tLower)) type = 'expense';
    else if (/(given|spent|paid|return|reimburse)/.test(tLower)) type = 'given';
    else if (!inferredDirectionHint) type = inferTypeFromText(contextText);

    const cleanedPerson = cleanPersonCandidate(rawPerson);
    let accountName = actor.name;
    if (cleanedPerson) {
      const matched =
        knownByName.get(cleanedPerson.toLowerCase()) ??
        store.accounts.find(
          (a) =>
            a.name.toLowerCase().includes(cleanedPerson.toLowerCase()) ||
            cleanedPerson.toLowerCase().includes(a.name.toLowerCase()),
        );
      if (matched) {
        accountName = matched.name;
      } else {
        accountName = cleanedPerson;
        if (!newAccountsMap.has(cleanedPerson.toLowerCase())) {
          newAccountsMap.set(cleanedPerson.toLowerCase(), {
            name: cleanedPerson,
            role: 'member',
          });
        }
      }
    }

    const paymentMode = normalizePaymentModeLoose(rawMode || contextText);
    const category = normalizeCategoryLoose(
      rawCategory || inferCategoryFromText(contextText, type),
      type,
    );
    const payee =
      rawPayee.trim().slice(0, 120) ||
      (type === 'taken'
        ? 'Atlas Trails Company Account'
        : type === 'revenue'
          ? 'Client Booking'
          : 'General Vendor');
    const description =
      rawRemarks.trim().slice(0, 240) || `${category} (${payee})`;

    rows.push({
      rowNumber,
      date: parseSmartDate(rawDate, todayIso),
      accountName,
      type,
      paymentMode,
      payee,
      category,
      amount,
      description,
      isAdjustment: /adjust|settle/i.test(contextText),
    });
  });

  const newAccounts = Array.from(newAccountsMap.values());
  return {
    sheetSummary: `Analyzed "${fileName}": ${rows.length} valid row${rows.length === 1 ? '' : 's'} ready${
      newAccounts.length > 0 ? `, ${newAccounts.length} new account${newAccounts.length === 1 ? '' : 's'} detected` : ''
    }${skippedRows.length > 0 ? `, ${skippedRows.length} skipped` : ''}.`,
    newAccounts,
    rows,
    skippedRows,
  };
}
