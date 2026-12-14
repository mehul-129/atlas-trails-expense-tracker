import * as XLSX from 'xlsx';
import {
  computeBalanceSheet,
  computeCashAndBankBook,
  computeGstSummary,
  computeProfitAndLoss,
  computeTrialBalance,
  deriveVoucherLines,
  inferVoucherType,
} from './accountingEngine.ts';
import type {
  AccountHolder,
  AccountLedgerSummary,
  AuditLogEntry,
  BillRecord,
  LedgerTransaction,
  SalaryRecord,
} from './types.ts';

export const SAMPLE_EXCEL_HEADERS = [
  'Date',
  'Person',
  'Transaction Type',
  'Payment Mode',
  'Payee/Where Spent',
  'Category',
  'Amount',
  'Remarks',
];

export function downloadSampleExcelTemplate(): void {
  const rows = [
    {
      Date: '2026-12-13',
      Person: 'Rahul',
      'Transaction Type': 'Given',
      'Payment Mode': 'UPI',
      'Payee/Where Spent': 'Bhuj Fuel Station',
      Category: 'Travel & Transport',
      Amount: 4200,
      Remarks: 'Diesel refill for convoy SUV',
    },
    {
      Date: '2026-12-13',
      Person: 'Ritika',
      'Transaction Type': 'Taken',
      'Payment Mode': 'NetBanking',
      'Payee/Where Spent': 'Atlas Trails HDFC Account',
      Category: 'Company Float',
      Amount: 25000,
      Remarks: 'Advance taken for upcoming Jaipur batch',
    },
    {
      Date: '2026-12-13',
      Person: 'Nitin',
      'Transaction Type': 'Revenue',
      'Payment Mode': 'UPI',
      'Payee/Where Spent': 'Client Booking #AT-409',
      Category: 'Tour Packages Revenue',
      Amount: 78000,
      Remarks: '4 guests Spiti package payment received',
    },
  ];

  const ws = XLSX.utils.json_to_sheet(rows, { header: SAMPLE_EXCEL_HEADERS });
  ws['!cols'] = [
    { wch: 14 },
    { wch: 14 },
    { wch: 18 },
    { wch: 16 },
    { wch: 26 },
    { wch: 22 },
    { wch: 12 },
    { wch: 36 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Atlas_Trails_Template');
  XLSX.writeFile(wb, 'Atlas_Trails_Accounting_Template.xlsx');
}

export function exportAllDataToExcel(
  transactions: LedgerTransaction[],
  accountSummaries: AccountLedgerSummary[],
  salaries: SalaryRecord[],
  accounts?: AccountHolder[],
  openingBalance = 0,
  bills: BillRecord[] = [],
  auditLogs: AuditLogEntry[] = [],
): void {
  const wb = XLSX.utils.book_new();
  const resolvedAccounts = accounts ?? accountSummaries.map((s) => s.account);

  const txRows = transactions.map((tx) => ({
    Voucher_No: tx.voucherNumber ?? tx.id,
    Voucher_Type: inferVoucherType(tx),
    Date: tx.date,
    Person: tx.accountName,
    Transaction_Type: tx.type.toUpperCase(),
    Payment_Mode: tx.paymentMode,
    Payee_Party: tx.payee,
    Category: tx.category,
    Base_Amount: tx.baseAmount ?? tx.amount,
    GST_Rate: tx.gstRate ?? 0,
    GST_Amount: tx.gstAmount ?? 0,
    Total_Amount: tx.amount,
    Invoice_No: tx.invoiceNumber ?? '',
    Party_GSTIN: tx.partyGstin ?? '',
    BRS_Status: tx.paymentMode === 'Cash' ? 'Cash Settled' : tx.reconciled ? 'Cleared' : 'Uncleared',
    Remarks: tx.description,
  }));
  const txSheet = XLSX.utils.json_to_sheet(txRows);
  XLSX.utils.book_append_sheet(wb, txSheet, 'Vouchers_DayBook');

  const tb = computeTrialBalance(resolvedAccounts, openingBalance, transactions);
  const tbRows = tb.rows.map((r) => ({
    Code: r.code,
    Account_Name: r.name,
    Group: r.group,
    Sub_Group: r.subGroup,
    Opening_Dr: r.openingDebit,
    Opening_Cr: r.openingCredit,
    Period_Dr: r.periodDebit,
    Period_Cr: r.periodCredit,
    Closing_Dr: r.closingDebit,
    Closing_Cr: r.closingCredit,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tbRows), 'Trial_Balance');

  const pnl = computeProfitAndLoss(resolvedAccounts, transactions);
  const pnlRows = [
    ...pnl.directIncome.map((i) => ({ Section: 'Direct Income', Head: i.name, Amount_INR: i.amount })),
    ...pnl.indirectIncome.map((i) => ({ Section: 'Indirect Income', Head: i.name, Amount_INR: i.amount })),
    { Section: 'TOTAL INCOME', Head: 'Total Operating Revenue', Amount_INR: pnl.totalIncome },
    ...pnl.directCosts.map((c) => ({ Section: 'Direct Costs', Head: c.name, Amount_INR: c.amount })),
    { Section: 'GROSS PROFIT', Head: 'Direct Income - Direct Costs', Amount_INR: pnl.grossProfit },
    ...pnl.indirectExpenses.map((e) => ({ Section: 'Indirect Expenses', Head: e.name, Amount_INR: e.amount })),
    { Section: 'NET PROFIT / LOSS', Head: 'Final Profit / (Loss)', Amount_INR: pnl.netProfit },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pnlRows), 'Profit_And_Loss');

  const bs = computeBalanceSheet(resolvedAccounts, openingBalance, transactions);
  const bsRows = [
    ...bs.assets.map((a) => ({ Side: 'Asset', Sub_Group: a.subGroup, Account: a.name, Amount_INR: a.amount })),
    { Side: 'TOTAL ASSETS', Sub_Group: '', Account: 'Total Assets', Amount_INR: bs.totalAssets },
    ...bs.liabilities.map((l) => ({ Side: 'Liability', Sub_Group: l.subGroup, Account: l.name, Amount_INR: l.amount })),
    ...bs.capitalAndEarnings.map((c) => ({ Side: 'Capital & Earnings', Sub_Group: 'Equity', Account: c.name, Amount_INR: c.amount })),
    { Side: 'TOTAL LIAB & EQUITY', Sub_Group: '', Account: 'Total Liabilities + Equity', Amount_INR: bs.totalLiabilitiesAndEquity },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(bsRows), 'Balance_Sheet');

  const summaryRows = accountSummaries.map((s) => ({
    Account_Holder: s.account.name,
    Access: s.account.role === 'admin' ? 'Admin' : 'Member',
    Money_Taken_From_Company: s.moneyTakenFromCompany,
    Money_Given_Or_Spent: s.moneyGivenOrSpentForCompany,
    Net_Amount: s.netAmount,
    Status: s.statusLabel,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Member_Ledgers');

  const gst = computeGstSummary(transactions);
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet([
      { Metric: 'Output GST Liability', CGST: gst.outputCgst, SGST: gst.outputSgst, IGST: gst.outputIgst, Total: gst.outputTaxTotal },
      { Metric: 'Input GST Credit (ITC)', CGST: gst.inputCgst, SGST: gst.inputSgst, IGST: gst.inputIgst, Total: gst.inputItcTotal },
      { Metric: 'Net GST Payable', CGST: '', SGST: '', IGST: '', Total: gst.netGstPayable },
      { Metric: 'TDS Deducted / Recorded', CGST: '', SGST: '', IGST: '', Total: gst.tdsTotal },
    ]),
    'GST_Summary',
  );

  if (bills.length > 0) {
    const billRows = bills.map((b) => ({
      Kind: b.kind === 'client_invoice' ? 'Client Invoice' : 'Vendor Bill',
      Date: b.date,
      Due_Date: b.dueDate,
      Invoice_No: b.invoiceNumber,
      Party: b.partyName,
      GSTIN: b.partyGstin ?? '',
      Base_Amount: b.baseAmount,
      GST: b.gstAmount,
      Total_Amount: b.totalAmount,
      Paid_Amount: b.paidAmount,
      Status: b.status,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(billRows), 'Bills_Invoices');
  }

  const salaryRows = salaries.map((sal) => ({
    Employee: sal.employeeName,
    Group: sal.roleTitle,
    Initial_Locked_Salary: sal.initialSalary,
    Current_Monthly_Salary: sal.currentSalary,
    Revisions_Count: sal.revisions.length,
    Locked: sal.isLocked ? 'Yes' : 'No',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(salaryRows), 'Salary_Payroll');

  if (auditLogs.length > 0) {
    const auditRows = auditLogs.map((a) => ({
      Timestamp: a.timestamp,
      Logged_By: a.actorName,
      Action: a.action,
      Reference: a.reference ?? '',
      Details: a.details,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(auditRows), 'Audit_Log');
  }

  const today = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Atlas_Trails_CA_Pack_${today}.xlsx`);
}

export function exportReportWorkbook(
  reportKind: 'pnl' | 'balance_sheet' | 'trial_balance' | 'day_book' | 'member_ledgers',
  params: {
    accounts: AccountHolder[];
    openingBalance: number;
    transactions: LedgerTransaction[];
    accountSummaries: AccountLedgerSummary[];
    dateFrom?: string | null;
    dateTo?: string | null;
  },
): void {
  const wb = XLSX.utils.book_new();
  const today = new Date().toISOString().slice(0, 10);

  if (reportKind === 'pnl') {
    const pnl = computeProfitAndLoss(params.accounts, params.transactions, params.dateFrom, params.dateTo);
    const rows = [
      ...pnl.directIncome.map((i) => ({ Section: 'Direct Income', Account: i.name, Amount_INR: i.amount })),
      ...pnl.indirectIncome.map((i) => ({ Section: 'Indirect Income', Account: i.name, Amount_INR: i.amount })),
      { Section: 'Total Income', Account: '', Amount_INR: pnl.totalIncome },
      ...pnl.directCosts.map((c) => ({ Section: 'Direct Costs', Account: c.name, Amount_INR: c.amount })),
      { Section: 'Gross Profit', Account: '', Amount_INR: pnl.grossProfit },
      ...pnl.indirectExpenses.map((e) => ({ Section: 'Indirect Expenses', Account: e.name, Amount_INR: e.amount })),
      { Section: 'Net Profit / (Loss)', Account: '', Amount_INR: pnl.netProfit },
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Profit_And_Loss');
    XLSX.writeFile(wb, `Atlas_Trails_PnL_${today}.xlsx`);
    return;
  }

  if (reportKind === 'balance_sheet') {
    const bs = computeBalanceSheet(
      params.accounts,
      params.openingBalance,
      params.transactions,
      params.dateTo,
    );
    const rows = [
      ...bs.assets.map((a) => ({ Side: 'Assets', Group: a.subGroup, Account: a.name, Amount_INR: a.amount })),
      { Side: 'Total Assets', Group: '', Account: '', Amount_INR: bs.totalAssets },
      ...bs.liabilities.map((l) => ({ Side: 'Liabilities', Group: l.subGroup, Account: l.name, Amount_INR: l.amount })),
      ...bs.capitalAndEarnings.map((c) => ({ Side: 'Capital & Retained Earnings', Group: 'Equity', Account: c.name, Amount_INR: c.amount })),
      { Side: 'Total Liabilities & Equity', Group: '', Account: '', Amount_INR: bs.totalLiabilitiesAndEquity },
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Balance_Sheet');
    XLSX.writeFile(wb, `Atlas_Trails_BalanceSheet_${today}.xlsx`);
    return;
  }

  if (reportKind === 'trial_balance') {
    const tb = computeTrialBalance(
      params.accounts,
      params.openingBalance,
      params.transactions,
      params.dateFrom,
      params.dateTo,
    );
    const rows = tb.rows.map((r) => ({
      Code: r.code,
      Account: r.name,
      Group: r.group,
      Opening_Dr: r.openingDebit,
      Opening_Cr: r.openingCredit,
      Period_Dr: r.periodDebit,
      Period_Cr: r.periodCredit,
      Closing_Dr: r.closingDebit,
      Closing_Cr: r.closingCredit,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Trial_Balance');
    XLSX.writeFile(wb, `Atlas_Trails_TrialBalance_${today}.xlsx`);
    return;
  }

  if (reportKind === 'day_book') {
    const dayRows = params.transactions
      .filter((tx) => {
        if (params.dateFrom && tx.date < params.dateFrom) return false;
        if (params.dateTo && tx.date > params.dateTo) return false;
        return true;
      })
      .map((tx) => {
        const lines = deriveVoucherLines(tx, params.accounts);
        return {
          Date: tx.date,
          Voucher_No: tx.voucherNumber ?? tx.id,
          Voucher_Type: inferVoucherType(tx),
          Party: tx.payee,
          Narration: tx.description,
          Mode: tx.paymentMode,
          Double_Entry_Lines: lines
            .map((l) => `${l.debit > 0 ? 'Dr' : 'Cr'} ${l.coaName}: ${l.debit > 0 ? l.debit : l.credit}`)
            .join(' | '),
          Amount_INR: tx.amount,
        };
      });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dayRows), 'Day_Book');

    const bank = computeCashAndBankBook(
      'bank',
      params.accounts,
      params.openingBalance,
      params.transactions,
      params.dateFrom,
      params.dateTo,
    );
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(bank.rows), 'Bank_UPI_Book');

    const cash = computeCashAndBankBook(
      'cash',
      params.accounts,
      params.openingBalance,
      params.transactions,
      params.dateFrom,
      params.dateTo,
    );
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cash.rows), 'Cash_Book');
    XLSX.writeFile(wb, `Atlas_Trails_Day_Cash_Bank_Book_${today}.xlsx`);
    return;
  }

  const memberRows = params.accountSummaries.map((s) => ({
    Account_Holder: s.account.name,
    Access: s.account.role === 'admin' ? 'Admin' : 'Member',
    Money_Taken_From_Company: s.moneyTakenFromCompany,
    Money_Given_Or_Spent: s.moneyGivenOrSpentForCompany,
    Net_Balance: s.netAmount,
    Status: s.statusLabel,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(memberRows), 'Member_Ledgers');
  XLSX.writeFile(wb, `Atlas_Trails_Member_Ledgers_${today}.xlsx`);
}

export async function readSpreadsheetHeadersAndRows(
  file: File,
): Promise<{ headers: string[]; rows: Record<string, unknown>[] }> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) return { headers: [], rows: [] };
  const sheet = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  const headerSet = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (key.trim()) headerSet.add(key);
    }
  }
  return { headers: Array.from(headerSet), rows };
}
