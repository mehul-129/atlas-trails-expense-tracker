import type {
  AccountHolder,
  LedgerTransaction,
  SalaryRecord,
} from './types.ts';

export const FIXED_ACCOUNT_HOLDERS: AccountHolder[] = [
  {
    id: 'nitin',
    name: 'Nitin',
    username: 'nitin',
    email: 'nitin@atlastrails.in',
    role: 'admin',
    designation: 'Director & Finance Admin',
  },
  {
    id: 'rahul',
    name: 'Rahul',
    username: 'rahul',
    email: 'rahul@atlastrails.in',
    role: 'member',
    designation: 'Operations & Fleet Lead',
  },
  {
    id: 'ritika',
    name: 'Ritika',
    username: 'ritika',
    email: 'ritika@atlastrails.in',
    role: 'member',
    designation: 'Stays & Guest Experience',
  },
  {
    id: 'amit',
    name: 'Amit',
    username: 'amit',
    email: 'amit@atlastrails.in',
    role: 'member',
    designation: 'Expeditions & Field Ops',
  },
];

export const INITIAL_COMPANY_OPENING_BALANCE = 0;

export const INITIAL_SEED_TRANSACTIONS: LedgerTransaction[] = [];

export const INITIAL_SEED_SALARIES: SalaryRecord[] = [
  {
    id: 'sal-nitin',
    employeeName: 'Nitin',
    roleTitle: 'Director & Finance Admin (Account Holder)',
    linkedAccountId: 'nitin',
    initialSalary: 0,
    currentSalary: 0,
    isLocked: true,
    createdAt: '2026-12-13T00:00:00.000Z',
    revisions: [],
  },
  {
    id: 'sal-rahul',
    employeeName: 'Rahul',
    roleTitle: 'Operations & Fleet Lead (Account Holder)',
    linkedAccountId: 'rahul',
    initialSalary: 0,
    currentSalary: 0,
    isLocked: true,
    createdAt: '2026-12-13T00:00:00.000Z',
    revisions: [],
  },
  {
    id: 'sal-ritika',
    employeeName: 'Ritika',
    roleTitle: 'Stays & Guest Experience (Account Holder)',
    linkedAccountId: 'ritika',
    initialSalary: 0,
    currentSalary: 0,
    isLocked: true,
    createdAt: '2026-12-13T00:00:00.000Z',
    revisions: [],
  },
  {
    id: 'sal-amit',
    employeeName: 'Amit',
    roleTitle: 'Expeditions & Field Ops (Account Holder)',
    linkedAccountId: 'amit',
    initialSalary: 0,
    currentSalary: 0,
    isLocked: true,
    createdAt: '2026-12-13T00:00:00.000Z',
    revisions: [],
  },
];
