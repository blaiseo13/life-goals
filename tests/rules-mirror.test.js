// Runs offline: node tests/rules-mirror.test.js
// Checks the access logic in rules-mirror.js (the same logic as firestore.rules).
// The real-rules version of these checks is tests/firestore-rules.test.mjs (needs the Firebase emulator + Java).
const { allowed } = require('../rules-mirror.js');
let pass = 0, failN = 0;
function t(name, got, want) { if (got === want) pass++; else { failN++; console.log('FAIL:', name, 'got', got, 'want', want); } }

const now = Date.now();
const CODE = 'a'.repeat(24);
const db = {
  'users/A': { name: 'A' },
  'users/A/books/b1': { title: 'x' },
  'users/A/logs/l1': { pages: 5 },
  'shared/A': { name: 'A' },
  'shared/B': { name: 'B' },
  'shared/C': { name: 'C' },
  'users/A/friends/F': { via: 'x' },     // F may read A's shared doc
  ['invites/' + CODE]: { from: 'A', fromName: 'A', createdAt: now, expiresAt: now + 7 * 864e5 },
  ['invites/' + 'e'.repeat(24)]: { from: 'A', fromName: 'A', createdAt: now - 9 * 864e5, expiresAt: now - 2 * 864e5 }
};

// Private data: owner only
t('owner reads profile', allowed('get', 'users/A', 'A', db), true);
t('other cannot read profile', allowed('get', 'users/A', 'B', db), false);
t('signed-out cannot read profile', allowed('get', 'users/A', null, db), false);
t('owner lists books', allowed('list', 'users/A/books', 'A', db), true);
t('friend cannot list books', allowed('list', 'users/A/books', 'F', db), false);
t('friend cannot read a log', allowed('get', 'users/A/logs/l1', 'F', db), false);
t('other cannot write my books', allowed('create', 'users/A/books/b2', 'B', db, { title: 'y' }), false);
t('nobody can list all users', allowed('list', 'users', 'A', db), false);

// Shared doc: owner + friends read; owner writes; only allowed keys
t('friend reads shared', allowed('get', 'shared/A', 'F', db), true);
t('stranger cannot read shared', allowed('get', 'shared/A', 'B', db), false);
t('nobody lists shared', allowed('list', 'shared', 'A', db), false);
t('owner writes shared', allowed('update', 'shared/A', 'A', db, { name: 'A', reading: [], goal: {}, updatedAt: 1, photo: '' }), true);
t('shared rejects extra fields', allowed('update', 'shared/A', 'A', db, { name: 'A', logs: [] }), false);
t('friend cannot write shared', allowed('update', 'shared/A', 'F', db, { name: 'hack' }), false);
t('friend list is owner-only', allowed('list', 'users/A/friends', 'F', db), false);

// Invites
t('signed-in gets invite by code', allowed('get', 'invites/' + CODE, 'B', db), true);
t('signed-out cannot get invite', allowed('get', 'invites/' + CODE, null, db), false);
t('nobody lists invites', allowed('list', 'invites', 'B', db), false);
t('create own invite', allowed('create', 'invites/' + 'n'.repeat(24), 'A', db, { from: 'A', fromName: 'A', createdAt: now, expiresAt: now + 7 * 864e5 }, now), true);
t('cannot create invite as someone else', allowed('create', 'invites/' + 'n'.repeat(24), 'B', db, { from: 'A', fromName: 'A', createdAt: now, expiresAt: now + 864e5 }, now), false);
t('short code rejected', allowed('create', 'invites/short', 'A', db, { from: 'A', fromName: 'A', createdAt: now, expiresAt: now + 864e5 }, now), false);
t('expiry over 31 days rejected', allowed('create', 'invites/' + 'n'.repeat(24), 'A', db, { from: 'A', fromName: 'A', createdAt: now, expiresAt: now + 40 * 864e5 }, now), false);
t('only maker deletes invite', allowed('delete', 'invites/' + CODE, 'B', db), false);
t('maker deletes invite', allowed('delete', 'invites/' + CODE, 'A', db), true);

// Accepting an invite (B accepts A's code): both entries
t('B adds A to own list with A\'s code', allowed('create', 'users/B/friends/A', 'B', db, { via: CODE, name: 'A', since: now }, now), true);
t('B adds self to A\'s list with A\'s code', allowed('create', 'users/A/friends/B', 'B', db, { via: CODE, name: 'B', since: now }, now), true);
t('B cannot add C to A\'s list', allowed('create', 'users/A/friends/C', 'B', db, { via: CODE, name: 'C', since: now }, now), false);
t('A cannot add self to C\'s list with own code', allowed('create', 'users/C/friends/A', 'A', db, { via: CODE, name: 'A', since: now }, now), false);
t('no code = no friendship', allowed('create', 'users/A/friends/B', 'B', db, { via: 'z'.repeat(24), name: 'B', since: now }, now), false);
t('expired code rejected', allowed('create', 'users/A/friends/B', 'B', db, { via: 'e'.repeat(24), name: 'B', since: now }, now), false);
t('cannot befriend self', allowed('create', 'users/A/friends/A', 'A', db, { via: CODE, name: 'A', since: now }, now), false);
t('extra fields rejected', allowed('create', 'users/A/friends/B', 'B', db, { via: CODE, name: 'B', since: now, admin: true }, now), false);
t('friend entries cannot be edited', allowed('update', 'users/A/friends/F', 'A', db, { via: 'x', name: 'n', since: 1 }), false);
t('either side can unfriend (owner)', allowed('delete', 'users/A/friends/F', 'A', db), true);
t('either side can unfriend (friend)', allowed('delete', 'users/A/friends/F', 'F', db), true);
t('stranger cannot unfriend', allowed('delete', 'users/A/friends/F', 'B', db), false);

// Unknown paths are closed
t('unknown collection closed', allowed('get', 'admin/x', 'A', db), false);

console.log(pass + ' passed, ' + failN + ' failed');
process.exit(failN ? 1 : 0);
