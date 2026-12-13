import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAccountLedgerSummaries,
  computeCompanyCashSummary,
  computeCurrentSalary,
  computePaymentModeSpend,
  computePeriodMetrics,
  formatINR,
  guessColumnMapping,
  mapAndValidateExcelRows,
} from './finance.ts';
import { FIXED_ACCOUNT_HOLDERS } from './seedData.ts';
import type { LedgerTransaction, SalaryRecord } from './types.ts';

test('formatINR uses Indian comma grouping cleanly', () => {
  assert.equal(formatINR(150000), '₹1,50,000');
  assert.equal(formatINR(-24500), '-₹24,500');
});

test('computeAccountLedgerSummaries calculates receivables and payables accurately', () => {
  const txs: LedgerTransaction[] = [
    {
      id: '1',
      date: '2026-12-01',
      type: 'taken',
      accountId: 'nitin',
      accountName: 'Nitin',
      category: 'Float',
      payee: 'Company Bank',
      description: 'Advance',
      amount: 100000,
      paymentMode: 'NetBanking',
      createdAt: '2026-12-01T10:00:00Z',
      createdBy: 'nitin',
    },
    {
      id: '2',
      date: '2026-12-02',
      type: 'given',
      accountId: 'nitin',
      accountName: 'Nitin',
      category: 'Vendor Payment',
      payee: 'Hotel Leh',
      description: 'Paid hotel',
      amount: 60000,
      paymentMode: 'UPI',
      createdAt: '2026-12-02T10:00:00Z',
      createdBy: 'nitin',
    },
    {
      id: '3',
      date: '2026-12-03',
      type: 'taken',
      accountId: 'rahul',
      accountName: 'Rahul',
      category: 'Float',
      payee: 'Company Bank',
      description: 'Advance',
      amount: 40000,
      paymentMode: 'Cash',
      createdAt: '2026-12-03T10:00:00Z',
      createdBy: 'nitin',
    },
    {
      id: '4',
      date: '2026-12-04',
      type: 'given',
      accountId: 'rahul',
      accountName: 'Rahul',
      category: 'Travel & Fleet',
      payee: 'Fuel Pump',
      description: 'Diesel & permits',
      amount: 55000,
      paymentMode: 'UPI',
      createdAt: '2026-12-04T10:00:00Z',
      createdBy: 'rahul',
    },
  ];

  const summaries = computeAccountLedgerSummaries(FIXED_ACCOUNT_HOLDERS, txs);
  const nitin = summaries.find((s) => s.account.id === 'nitin')!;
  const rahul = summaries.find((s) => s.account.id === 'rahul')!;
  const amit = summaries.find((s) => s.account.id === 'amit')!;

  assert.equal(nitin.status, 'owes_company');
  assert.equal(nitin.statusLabel, 'Owes to Company');
  assert.equal(nitin.netAmount, 40000);

  assert.equal(rahul.status, 'receivable_from_company');
  assert.equal(rahul.statusLabel, 'Receivable from Company');
  assert.equal(rahul.netAmount, 15000);

  assert.equal(amit.status, 'settled');
  assert.equal(amit.netAmount, 0);

  const salaries: SalaryRecord[] = [
    {
      id: 'sal-1',
      employeeName: 'Staff A',
      roleTitle: 'Tour Captain',
      initialSalary: 30000,
      currentSalary: 35000,
      isLocked: true,
      createdAt: '2026-12-01T00:00:00Z',
      revisions: [
        {
          id: 'rev-1',
          direction: 'increment',
          deltaAmount: 5000,
          previousSalary: 30000,
          newSalary: 35000,
          effectiveDate: '2026-12-01',
          reason: 'Increment',
          createdAt: '2026-12-01T00:00:00Z',
          createdBy: 'nitin',
        },
      ],
    },
  ];

  const cash = computeCompanyCashSummary(500000, FIXED_ACCOUNT_HOLDERS, txs, salaries);
  assert.equal(cash.totalReceivableFromMembers, 40000);
  assert.equal(cash.totalPayableToMembers, 15000);
  assert.equal(cash.totalExpensesIncurred, 115000);
  assert.equal(cash.totalMoneyAvailableInCompany, 500000 - 140000 - 35000);
});

test('computePeriodMetrics separates This Month vs This Quarter revenue, cost, and profit', () => {
  const txs: LedgerTransaction[] = [
    {
      id: 'r1',
      date: '2026-10-15',
      type: 'revenue',
      accountId: 'nitin',
      accountName: 'Nitin',
      category: 'Bookings',
      payee: 'Oct Client',
      description: 'Oct batch',
      amount: 200000,
      paymentMode: 'NetBanking',
      createdAt: '2026-10-15T10:00:00Z',
      createdBy: 'nitin',
    },
    {
      id: 'r2',
      date: '2026-12-05',
      type: 'revenue',
      accountId: 'nitin',
      accountName: 'Nitin',
      category: 'Bookings',
      payee: 'Dec Client',
      description: 'Dec batch',
      amount: 300000,
      paymentMode: 'UPI',
      createdAt: '2026-12-05T10:00:00Z',
      createdBy: 'nitin',
    },
    {
      id: 'c1',
      date: '2026-12-06',
      type: 'given',
      accountId: 'amit',
      accountName: 'Amit',
      category: 'Stay',
      payee: 'Kaza Eco Lodge',
      description: 'Rooms',
      amount: 80000,
      paymentMode: 'UPI',
      createdAt: '2026-12-06T10:00:00Z',
      createdBy: 'amit',
    },
  ];

  const month = computePeriodMetrics(txs, 'month', '2026-12-13');
  assert.equal(month.totalRevenue, 300000);
  assert.equal(month.totalCost, 80000);
  assert.equal(month.netProfit, 220000);

  const quarter = computePeriodMetrics(txs, 'quarter', '2026-12-13');
  assert.equal(quarter.totalRevenue, 500000);
  assert.equal(quarter.totalCost, 80000);
  assert.equal(quarter.netProfit, 420000);

  const modeSpend = computePaymentModeSpend(txs);
  assert.equal(modeSpend.UPI, 80000);
  assert.equal(modeSpend.NetBanking, 0);
});

test('guessColumnMapping and mapAndValidateExcelRows map arbitrary Excel headers cleanly', () => {
  const headers = ['Txn Date', 'Member', 'Kind', 'Mode', 'Paid To', 'INR', 'Memo'];
  const mapping = guessColumnMapping(headers);
  assert.equal(mapping.date, 'Txn Date');
  assert.equal(mapping.person, 'Member');
  assert.equal(mapping.type, 'Kind');
  assert.equal(mapping.paymentMode, 'Mode');
  assert.equal(mapping.payee, 'Paid To');
  assert.equal(mapping.amount, 'INR');
  assert.equal(mapping.remarks, 'Memo');

  const rows = [
    {
      'Txn Date': '2026-12-12',
      Member: 'Ritika',
      Kind: 'Given',
      Mode: 'UPI',
      'Paid To': 'Jaipur Heritage Inn',
      INR: '₹14,500',
      Memo: 'Room advance',
    },
    {
      'Txn Date': '2026-12-12',
      Member: 'UnknownUser',
      Kind: 'Given',
      Mode: 'UPI',
      'Paid To': 'Vendor',
      INR: '0',
      Memo: 'Bad row',
    },
  ];

  const validated = mapAndValidateExcelRows(rows, mapping, FIXED_ACCOUNT_HOLDERS);
  assert.equal(validated[0].isValid, true);
  assert.equal(validated[0].normalized?.accountId, 'ritika');
  assert.equal(validated[0].normalized?.payee, 'Jaipur Heritage Inn');
  assert.equal(validated[0].normalized?.amount, 14500);

  assert.equal(validated[1].isValid, false);
  assert.ok(validated[1].errors.some((e) => e.includes('Person must match an account')));
});

test('computeCurrentSalary applies increments and decrements accurately', () => {
  assert.equal(
    computeCurrentSalary(32000, [{ deltaAmount: 5000 }, { deltaAmount: -2000 }]),
    35000,
  );
  assert.equal(computeCurrentSalary(0, [{ deltaAmount: 10000 }]), 10000);
});

test('FIXED_ACCOUNT_HOLDERS grants Admin role exclusively to Nitin and Ritika', () => {
  const admins = FIXED_ACCOUNT_HOLDERS.filter((a) => a.role === 'admin').map((a) => a.id);
  const members = FIXED_ACCOUNT_HOLDERS.filter((a) => a.role === 'member').map((a) => a.id);
  assert.deepEqual(admins, ['nitin', 'ritika']);
  assert.deepEqual(members, ['rahul', 'amit']);
});

test('computeAccountLedgerSummaries supports newly added company accounts dynamically', () => {
  const extended = [
    ...FIXED_ACCOUNT_HOLDERS,
    {
      id: 'mehul',
      name: 'Mehul',
      username: 'mehul',
      email: 'mehul@atlastrails.in',
      role: 'member' as const,
      designation: 'Fleet Operations',
    },
  ];
  const summaries = computeAccountLedgerSummaries(extended, [
    {
      id: 'tx-m1',
      date: '2026-12-13',
      type: 'taken',
      accountId: 'mehul',
      accountName: 'Mehul',
      category: 'Company Float',
      payee: 'Company Account',
      description: 'Trip advance',
      amount: 12000,
      paymentMode: 'UPI',
      createdAt: '2026-12-13T10:00:00Z',
      createdBy: 'nitin',
    },
  ]);
  const mehul = summaries.find((s) => s.account.id === 'mehul');
  assert.ok(mehul);
  assert.equal(mehul.netAmount, 12000);
  assert.equal(mehul.status, 'owes_company');
});
