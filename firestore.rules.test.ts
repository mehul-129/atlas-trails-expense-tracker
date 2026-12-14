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
    'UserProfile',
    'AdminRegistry',
    'Workspace',
    'WorkspaceMember',
    'WorkspaceInvite',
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

  // 2. Email verification + bootstrapped admin
  assert.ok(
    rules.includes('request.auth.token.email_verified == true'),
    'Must require email_verified == true',
  );
  assert.ok(
    rules.includes("request.auth.token.email.lower() == 'mehulmaheshwari0009@gmail.com'"),
    'Must include bootstrapped runtime admin email',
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
    'Audit logs must be append-only',
  );

  // 7. No blanket isSignedIn() list queries
  assert.ok(
    !/allow\s+list:\s*if\s*isSignedIn\(\)\s*;/.test(rules),
    'Blanket allow list: if isSignedIn() is forbidden',
  );

  // 8. Guest read-only non-PII guard & bootstrap admin wipe support
  assert.ok(
    rules.includes("request.auth.token.firebase.sign_in_provider == 'anonymous'"),
    'Must explicitly identify anonymous guest sign-in provider',
  );
  assert.ok(
    rules.includes('function isWorkspaceViewer(workspaceId)'),
    'Must route non-PII reads through isWorkspaceViewer',
  );
  assert.ok(
    rules.includes('allow delete: if isValidId(workspaceId) && isBootstrapAdmin();'),
    'Bootstrap admin must be authorized to wipe workspace document',
  );
});
