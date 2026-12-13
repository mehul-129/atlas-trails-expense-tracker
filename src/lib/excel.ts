import * as XLSX from 'xlsx';
import type {
  AccountLedgerSummary,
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
      Category: 'Travel & Fleet',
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
      Category: 'Trip Bookings',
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
    { wch: 18 },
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
): void {
  const wb = XLSX.utils.book_new();

  const txRows = transactions.map((tx) => ({
    Date: tx.date,
    Person: tx.accountName,
    'Transaction Type': tx.type.toUpperCase(),
    'Payment Mode': tx.paymentMode,
    'Payee/Where Spent': tx.payee,
    Category: tx.category,
    Amount: tx.amount,
    Remarks: tx.description,
  }));
  const txSheet = XLSX.utils.json_to_sheet(txRows, { header: SAMPLE_EXCEL_HEADERS });
  txSheet['!cols'] = [
    { wch: 14 },
    { wch: 14 },
    { wch: 18 },
    { wch: 16 },
    { wch: 26 },
    { wch: 18 },
    { wch: 14 },
    { wch: 38 },
  ];
  XLSX.utils.book_append_sheet(wb, txSheet, 'Transactions');

  const summaryRows = accountSummaries.map((s) => ({
    Account_Holder: s.account.name,
    Designation: s.account.designation,
    Money_Taken_From_Company: s.moneyTakenFromCompany,
    Money_Given_Or_Spent: s.moneyGivenOrSpentForCompany,
    Net_Amount: s.netAmount,
    Status: s.statusLabel,
  }));
  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Receivables_Payables');

  const salaryRows = salaries.map((sal) => ({
    Employee: sal.employeeName,
    Role: sal.roleTitle,
    Initial_Locked_Salary: sal.initialSalary,
    Current_Monthly_Salary: sal.currentSalary,
    Revisions_Count: sal.revisions.length,
    Locked: sal.isLocked ? 'Yes' : 'No',
  }));
  const salarySheet = XLSX.utils.json_to_sheet(salaryRows);
  XLSX.utils.book_append_sheet(wb, salarySheet, 'Salary_Payroll');

  const revisionRows = salaries.flatMap((sal) =>
    sal.revisions.map((rev) => ({
      Employee: sal.employeeName,
      Effective_Date: rev.effectiveDate,
      Direction: rev.direction,
      Delta_INR: rev.deltaAmount,
      Previous_Salary: rev.previousSalary,
      New_Salary: rev.newSalary,
      Reason: rev.reason,
    })),
  );
  if (revisionRows.length > 0) {
    const revSheet = XLSX.utils.json_to_sheet(revisionRows);
    XLSX.utils.book_append_sheet(wb, revSheet, 'Salary_Revisions');
  }

  const today = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Atlas_Trails_Backup_${today}.xlsx`);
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
