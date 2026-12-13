import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAiActions,
  normalizeCategoryLoose,
  normalizeIsoDateLoose,
  normalizePaymentModeLoose,
  type AtlasStoreSnapshot,
} from './aiActions.ts';
import { FIXED_ACCOUNT_HOLDERS, INITIAL_SEED_SALARIES } from './seedData.ts';

function createBaseSnapshot(): AtlasStoreSnapshot {
  return {
    accounts: [...FIXED_ACCOUNT_HOLDERS],
    openingBalance: 0,
    transactions: [],
    salaries: INITIAL_SEED_SALARIES.map((s) => ({ ...s, revisions: [...s.revisions] })),
  };
}

test('normalizePaymentModeLoose maps messy payment strings cleanly', () => {
  assert.equal(normalizePaymentModeLoose('GPay UPI'), 'UPI');
  assert.equal(normalizePaymentModeLoose('HDFC NEFT'), 'NetBanking');
  assert.equal(normalizePaymentModeLoose('Petty Cash'), 'Cash');
  assert.equal(normalizePaymentModeLoose('Corporate Visa Card'), 'Card / Other');
});

test('normalizeIsoDateLoose handles DD/MM/YYYY and fallback dates', () => {
  assert.equal(normalizeIsoDateLoose('13/12/2026', '2026-12-01'), '2026-12-13');
  assert.equal(normalizeIsoDateLoose('2026-11-05', '2026-12-01'), '2026-11-05');
  assert.equal(normalizeIsoDateLoose('invalid', '2026-12-01'), '2026-12-01');
});

test('applyAiActions can create a new account and immediately log transactions and opening cash against it', () => {
  const admin = FIXED_ACCOUNT_HOLDERS[0];
  const base = createBaseSnapshot();
  const res = applyAiActions(
    base,
    [
      { kind: 'update_opening_balance', openingBalance: 150000 },
      {
        kind: 'create_account',
        name: 'Mehul',
        designation: 'Operations Lead',
        role: 'member',
        initialSalary: 0,
      },
      {
        kind: 'create_transaction',
        date: '2026-12-13',
        accountName: 'Mehul',
        type: 'taken',
        category: 'Company Float',
        payee: 'Atlas Trails Company Account',
        amount: 20000,
        paymentMode: 'NetBanking',
        description: 'Spiti trip advance',
      },
      {
        kind: 'create_transaction',
        date: '2026-12-13',
        accountName: 'Rahul',
        type: 'given',
        category: normalizeCategoryLoose('Travel & Fleet', 'given'),
        payee: 'HP Fuel Station',
        amount: 3500,
        paymentMode: 'UPI',
        description: 'Diesel refill',
      },
    ],
    admin,
    '2026-12-13',
  );

  assert.equal(res.warnings.length, 0);
  assert.equal(res.applied.length, 4);
  assert.equal(res.nextStore.openingBalance, 150000);
  assert.equal(res.nextStore.accounts.length, 5);
  assert.equal(res.nextStore.accounts[4].name, 'Mehul');
  assert.equal(res.nextStore.salaries.length, 5);
  assert.equal(res.nextStore.transactions.length, 2);
  assert.equal(res.nextStore.transactions[1].accountName, 'Mehul');
  assert.equal(res.nextStore.transactions[0].accountName, 'Rahul');
});

test('applyAiActions deletes transactions and revises salaries while respecting locks', () => {
  const admin = FIXED_ACCOUNT_HOLDERS[0];
  const base = createBaseSnapshot();
  const step1 = applyAiActions(
    base,
    [
      {
        kind: 'create_salary',
        employeeName: 'Vikram',
        roleTitle: 'Fleet Driver',
        initialSalary: 18000,
      },
      {
        kind: 'create_transaction',
        date: '2026-12-12',
        accountName: 'Amit',
        type: 'given',
        category: 'Stay & Hotels',
        payee: 'Manali Lodge',
        amount: 6000,
        paymentMode: 'Cash',
        description: 'Room advance',
      },
    ],
    admin,
    '2026-12-13',
  );

  const txId = step1.nextStore.transactions[0].id;
  const step2 = applyAiActions(
    step1.nextStore,
    [
      {
        kind: 'revise_salary',
        employeeName: 'Vikram',
        direction: 'increment',
        amount: 2000,
        effectiveDate: '2026-12-15',
        reason: 'Winter route bonus',
      },
      {
        kind: 'delete_transaction',
        transactionId: txId,
        reason: 'Duplicate entry',
      },
    ],
    admin,
    '2026-12-13',
  );

  assert.equal(step2.nextStore.transactions.length, 0);
  const vikramSalary = step2.nextStore.salaries.find((s) => s.employeeName === 'Vikram');
  assert.ok(vikramSalary);
  assert.equal(vikramSalary.initialSalary, 18000);
  assert.equal(vikramSalary.currentSalary, 20000);
  assert.equal(vikramSalary.revisions.length, 1);
});
