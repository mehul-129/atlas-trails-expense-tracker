import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const DRAFT_RULES_PATH = path.resolve(process.cwd(), 'DRAFT_firestore.rules');
const BLUEPRINT_PATH = path.resolve(process.cwd(), 'firebase-blueprint.json');
const SPEC_PATH = path.resolve(process.cwd(), 'security_spec.md');

function loadActiveRules(): string {
  if (fs.existsSync(RULES_PATH)) return fs.readFileSync(RULES_PATH, 'utf8');
  return fs.readFileSync(DRAFT_RULES_PATH, 'utf8');
}

test('Phase 0 Security Spec & Blueprint integrity checks', () => {
  assert.ok(fs.existsSync(SPEC_PATH), 'security_spec.md must exist');
  const spec = fs.readFileSync(SPEC_PATH, 'utf8');
  assert.ok(spec.includes('Dirty Dozen'), 'security_spec.md must define Dirty Dozen payloads');

  assert.ok(fs.existsSync(BLUEPRINT_PATH), 'firebase-blueprint.json must exist');
  const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf8')) as {
    entities: Record<string, unknown>;
    firestore: Record<string, unknown>;
  };
  const requiredEntities = [
    'Workspace',
    'CompanyAccount',
    'AccountContact',
    'LedgerTransaction',
    'BillRecord',
    'SalaryRecord',
    'AuditLogEntry',
  ];
  for (const name of requiredEntities) {
    assert.ok(blueprint.entities[name], `Blueprint missing entity: ${name}`);
  }
});

test('Dirty Dozen invariants are enforced in Firestore security rules', () => {
  const rules = loadActiveRules();

  // 1. Default deny catch-all at top
  assert.ok(
    rules.includes('match /{document=**} {\n      allow read, write: if false;\n    }'),
    'Must start with default-deny catch-all rule',
  );

  // 2. Scoped strictly to atlas-trails workspace & legacy auth collections locked
  assert.ok(
    rules.includes("return workspaceId == 'atlas-trails';"),
    'Must restrict operations to atlas-trails workspace',
  );
  assert.ok(
    rules.includes('match /users/{uid} {\n      allow read, write: if false;\n    }'),
    'Legacy users collection must remain disabled',
  );
  assert.ok(
    rules.includes('existsAfter(/databases/$(database)/documents/workspaces/$(workspaceId))'),
    'Must support atomic workspace + subcollection bootstrap via existsAfter',
  );

  // 3. Anti-update-gap & strict keys
  assert.ok(rules.includes('keys().hasAll('), 'Create validation must check keys().hasAll');
  assert.ok(rules.includes('keys().hasOnly('), 'Create validation must check keys().hasOnly');
  assert.ok(rules.includes('affectedKeys().hasOnly('), 'Update actions must check affectedKeys().hasOnly');

  // 4. ID poisoning guard
  assert.ok(rules.includes("id.matches('^[a-zA-Z0-9_\\\\-]+$')"), 'Must enforce strict ID regex');

  // 5. Temporal integrity & ownerUid immutability
  assert.ok(rules.includes('incoming().createdAt == request.time'), 'Must enforce server time on create');
  assert.ok(rules.includes('incoming().updatedAt == request.time'), 'Must enforce server time on update');
  assert.ok(rules.includes('incoming().ownerUid == existing().ownerUid'), 'Must lock ownerUid');

  // 6. Salary lock & Audit log append-only & Month lock
  assert.ok(
    rules.includes('incoming().initialSalary == existing().initialSalary'),
    'Must lock initialSalary after creation',
  );
  assert.ok(
    rules.includes('isMonthUnlocked(workspaceId, incoming().date)'),
    'Must block transaction writes in locked months',
  );
  assert.ok(
    rules.includes('match /auditLogs/{logId}') && rules.includes('allow update: if false;'),
    'Audit logs must be append-only on update',
  );

  // 7. No blanket true reads or writes
  assert.ok(
    !/allow\s+(read|write|list|get|create|update|delete):\s*if\s*true\s*;/.test(rules),
    'Blanket allow ...: if true; is forbidden',
  );
});
