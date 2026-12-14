import test from 'node:test';
import assert from 'node:assert/strict';
import type { AtlasStoreSnapshot } from './aiActions.ts';
import { FIXED_ACCOUNT_HOLDERS, INITIAL_SEED_SALARIES } from './seedData.ts';
import { smartInterpretCommand, smartInterpretExcelRows } from './smartAiParser.ts';

function createSnapshot(): AtlasStoreSnapshot {
  return {
    accounts: [...FIXED_ACCOUNT_HOLDERS],
    openingBalance: 0,
    transactions: [],
    salaries: INITIAL_SEED_SALARIES.map((s) => ({ ...s, revisions: [...s.revisions] })),
    lockedMonths: [],
  };
}

test('smartInterpretCommand handles multi-action onboarding, opening cash, and ledger entries', () => {
  const res = smartInterpretCommand({
    prompt:
      'Add a new company account for Mehul, set opening cash balance to ₹1,50,000, and log ₹12,000 taken via NetBanking by Mehul',
    mode: 'command',
    store: createSnapshot(),
    actor: FIXED_ACCOUNT_HOLDERS[0],
    todayIso: '2026-12-14',
  });

  assert.equal(res.actions.length, 3);
  assert.deepEqual(res.actions[0], {
    kind: 'create_account',
    name: 'Mehul',
    role: 'member',
    initialSalary: 0,
  });
  assert.deepEqual(res.actions[1], {
    kind: 'update_opening_balance',
    openingBalance: 150000,
  });
  assert.equal(res.actions[2].kind, 'create_transaction');
  if (res.actions[2].kind === 'create_transaction') {
    assert.equal(res.actions[2].accountName, 'Mehul');
    assert.equal(res.actions[2].type, 'taken');
    assert.equal(res.actions[2].paymentMode, 'NetBanking');
    assert.equal(res.actions[2].amount, 12000);
  }
});

test('smartInterpretCommand parses single-entry receipt text cleanly', () => {
  const res = smartInterpretCommand({
    prompt: 'Rahul spent ₹4,500 via GPay at Kaza Eco Lodge for Spiti stay yesterday',
    mode: 'single_entry',
    store: createSnapshot(),
    actor: FIXED_ACCOUNT_HOLDERS[0],
    todayIso: '2026-12-14',
  });

  assert.equal(res.actions.length, 1);
  const act = res.actions[0];
  assert.equal(act.kind, 'create_transaction');
  if (act.kind === 'create_transaction') {
    assert.equal(act.date, '2026-12-13');
    assert.equal(act.accountName, 'Rahul');
    assert.equal(act.amount, 4500);
    assert.equal(act.paymentMode, 'UPI');
    assert.equal(act.type, 'given');
    assert.equal(act.payee, 'Kaza Eco Lodge');
    assert.equal(act.category, 'Hotel & Stay');
  }
});

test('smartInterpretExcelRows handles messy spreadsheets and detects new accounts without designations', () => {
  const parsed = smartInterpretExcelRows({
    fileName: 'Dec_Ledger.xlsx',
    headers: ['Txn Date', 'Staff', 'Nature', 'Via', 'Vendor', 'INR', 'Notes'],
    rawRows: [
      {
        'Txn Date': '13/12/2026',
        Staff: 'Vikram',
        Nature: 'Given',
        Via: 'PhonePe',
        Vendor: 'Manali Petrol Pump',
        INR: '₹3,200',
        Notes: 'Fuel for Innova',
      },
      {
        'Txn Date': '',
        Staff: '',
        Nature: 'Grand Total',
        Via: '',
        Vendor: '',
        INR: '3200',
        Notes: '',
      },
    ],
    store: createSnapshot(),
    actor: FIXED_ACCOUNT_HOLDERS[0],
    todayIso: '2026-12-14',
  });

  assert.equal(parsed.newAccounts.length, 1);
  assert.deepEqual(parsed.newAccounts[0], { name: 'Vikram', role: 'member' });
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].date, '2026-12-13');
  assert.equal(parsed.rows[0].paymentMode, 'UPI');
  assert.equal(parsed.rows[0].amount, 3200);
  assert.equal(parsed.skippedRows.length, 1);
});
