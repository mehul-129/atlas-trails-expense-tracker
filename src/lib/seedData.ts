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
  },
  {
    id: 'rahul',
    name: 'Rahul',
    username: 'rahul',
    email: 'rahul@atlastrails.in',
    role: 'member',
  },
  {
    id: 'ritika',
    name: 'Ritika',
    username: 'ritika',
    email: 'ritika@atlastrails.in',
    role: 'admin',
  },
  {
    id: 'amit',
    name: 'Amit',
    username: 'amit',
    email: 'amit@atlastrails.in',
    role: 'member',
  },
];

export const INITIAL_COMPANY_OPENING_BALANCE = 0;

export const INITIAL_SEED_TRANSACTIONS: LedgerTransaction[] = [];

export const INITIAL_SEED_SALARIES: SalaryRecord[] = [
  {
    id: 'sal-nitin',
    employeeName: 'Nitin',
    roleTitle: 'Admin',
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
    roleTitle: 'Member',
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
    roleTitle: 'Admin',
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
    roleTitle: 'Member',
    linkedAccountId: 'amit',
    initialSalary: 0,
    currentSalary: 0,
    isLocked: true,
    createdAt: '2026-12-13T00:00:00.000Z',
    revisions: [],
  },
];
