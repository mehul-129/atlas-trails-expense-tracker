import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areVoucherLinesBalanced,
  calculateGstBreakdown,
  computeBalanceSheet,
  computeCashAndBankBook,
  computeGstSummary,
  computeProfitAndLoss,
  computeTrialBalance,
  deriveVoucherLines,
  generateVoucherNumber,
} from './accountingEngine.ts';
import { FIXED_ACCOUNT_HOLDERS } from './seedData.ts';
import type { LedgerTransaction } from './types.ts';

test('calculateGstBreakdown splits CGST/SGST, IGST, and TDS accurately', () => {
  const exclusive = calculateGstBreakdown({
    amount: 100000,
    gstRate: 18,
    gstMode: 'cgst_sgst',
    isInclusive: false,
    tdsRate: 2,
  });
  assert.equal(exclusive.baseAmount, 100000);
  assert.equal(exclusive.gstAmount, 18000);
  assert.equal(exclusive.cgstAmount, 9000);
  assert.equal(exclusive.sgstAmount, 9000);
  assert.equal(exclusive.igstAmount, 0);
  assert.equal(exclusive.totalAmount, 118000);
  assert.equal(exclusive.tdsAmount, 2000);

  const inclusive = calculateGstBreakdown({
    amount: 52500,
    gstRate: 5,
    gstMode: 'igst',
    isInclusive: true,
  });
  assert.equal(inclusive.baseAmount, 50000);
  assert.equal(inclusive.igstAmount, 2500);
  assert.equal(inclusive.totalAmount, 52500);
});

test('generateVoucherNumber produces sequential Indian FY voucher codes', () => {
  const existing: Pick<LedgerTransaction, 'voucherNumber'>[] = [
    { voucherNumber: 'AT/26-27/PMT-001' },
    { voucherNumber: 'AT/26-27/PMT-002' },
    { voucherNumber: 'AT/26-27/RCT-001' },
  ];
  assert.equal(
    generateVoucherNumber('Payment', existing, '2026-12-13'),
    'AT/26-27/PMT-003',
  );
  assert.equal(
    generateVoucherNumber('Receipt', existing, '2027-02-10'),
    'AT/26-27/RCT-002',
  );
  assert.equal(
    generateVoucherNumber('Journal', existing, '2026-04-01'),
    'AT/26-27/JV-001',
  );
  assert.equal(
    generateVoucherNumber('Contra', existing, '2025-11-15'),
    'AT/25-26/CNT-001',
  );
});

test('Double-entry Trial Balance, P&L, and Balance Sheet remain strictly balanced across all voucher types', () => {
  const txs: LedgerTransaction[] = [
    {
      id: 'tx-1',
      date: '2026-12-01',
      type: 'revenue',
      voucherType: 'Receipt',
      voucherNumber: 'AT/26-27/RCT-001',
      accountId: 'nitin',
      accountName: 'Nitin',
      category: 'Tour Packages Revenue',
      payee: 'Spiti Group Booking',
      description: 'Package billing with 5% GST',
      amount: 210000,
      baseAmount: 200000,
      gstRate: 5,
      gstMode: 'cgst_sgst',
      gstAmount: 10000,
      cgstAmount: 5000,
      sgstAmount: 5000,
      paymentMode: 'NetBanking',
      reconciled: true,
      createdAt: '2026-12-01T10:00:00Z',
      createdBy: 'nitin',
    },
    {
      id: 'tx-2',
      date: '2026-12-02',
      type: 'taken',
      voucherType: 'Payment',
      voucherNumber: 'AT/26-27/PMT-001',
      accountId: 'rahul',
      accountName: 'Rahul',
      category: 'Company Float',
      payee: 'Rahul Advance',
      description: 'Cash float for Spiti convoy',
      amount: 50000,
      paymentMode: 'NetBanking',
      reconciled: false,
      createdAt: '2026-12-02T10:00:00Z',
      createdBy: 'nitin',
    },
    {
      id: 'tx-3',
      date: '2026-12-03',
      type: 'given',
      voucherType: 'Journal',
      voucherNumber: 'AT/26-27/JV-001',
      accountId: 'rahul',
      accountName: 'Rahul',
      category: 'Hotel & Stay',
      payee: 'Kaza Eco Lodge',
      description: 'Stay bill with 12% GST',
      amount: 33600,
      baseAmount: 30000,
      gstRate: 12,
      gstMode: 'cgst_sgst',
      gstAmount: 3600,
      cgstAmount: 1800,
      sgstAmount: 1800,
      paymentMode: 'UPI',
      createdAt: '2026-12-03T10:00:00Z',
      createdBy: 'nitin',
    },
    {
      id: 'tx-4',
      date: '2026-12-04',
      type: 'expense',
      voucherType: 'Contra',
      contraDirection: 'bank_to_cash',
      voucherNumber: 'AT/26-27/CNT-001',
      accountId: 'nitin',
      accountName: 'Nitin',
      category: 'Cash Withdrawal',
      payee: 'Self ATM Withdrawal',
      description: 'Moved funds to petty cash',
      amount: 20000,
      paymentMode: 'NetBanking',
      reconciled: true,
      createdAt: '2026-12-04T10:00:00Z',
      createdBy: 'nitin',
    },
    {
      id: 'tx-5',
      date: '2026-12-05',
      type: 'expense',
      voucherType: 'Payment',
      voucherNumber: 'AT/26-27/PMT-002',
      accountId: 'ritika',
      accountName: 'Ritika',
      category: 'Marketing',
      payee: 'Meta Ads India',
      description: 'Winter campaign with 18% IGST',
      amount: 11800,
      baseAmount: 10000,
      gstRate: 18,
      gstMode: 'igst',
      gstAmount: 1800,
      igstAmount: 1800,
      paymentMode: 'UPI',
      reconciled: true,
      createdAt: '2026-12-05T10:00:00Z',
      createdBy: 'ritika',
    },
  ];

  for (const tx of txs) {
    const lines = deriveVoucherLines(tx, FIXED_ACCOUNT_HOLDERS);
    assert.equal(areVoucherLinesBalanced(lines), true, `Voucher ${tx.id} must balance`);
  }

  const tb = computeTrialBalance(FIXED_ACCOUNT_HOLDERS, 100000, txs);
  assert.equal(tb.isBalanced, true);
  assert.equal(tb.totalClosingDebit, tb.totalClosingCredit);

  const pnl = computeProfitAndLoss(FIXED_ACCOUNT_HOLDERS, txs);
  assert.equal(pnl.totalIncome, 200000);
  assert.equal(pnl.totalDirectCosts, 30000);
  assert.equal(pnl.grossProfit, 170000);
  assert.equal(pnl.totalIndirectExpenses, 10000);
  assert.equal(pnl.netProfit, 160000);

  const bs = computeBalanceSheet(FIXED_ACCOUNT_HOLDERS, 100000, txs);
  assert.equal(bs.isBalanced, true);
  assert.equal(bs.totalAssets, bs.totalLiabilitiesAndEquity);

  const bankBook = computeCashAndBankBook('bank', FIXED_ACCOUNT_HOLDERS, 100000, txs);
  // 100,000 opening + 210,000 receipt - 50,000 taken - 20,000 contra - 11,800 marketing = 228,200
  assert.equal(bankBook.closingBookBalance, 228200);
  // Rahul's 50,000 PMT-001 was marked uncleared -> cleared bank = 278,200
  assert.equal(bankBook.clearedBalance, 278200);
  assert.equal(bankBook.unclearedDelta, -50000);

  const cashBook = computeCashAndBankBook('cash', FIXED_ACCOUNT_HOLDERS, 100000, txs);
  assert.equal(cashBook.closingBookBalance, 20000);

  const gst = computeGstSummary(txs);
  assert.equal(gst.outputTaxTotal, 10000);
  assert.equal(gst.inputItcTotal, 5400);
  assert.equal(gst.netGstPayable, 4600);
});
