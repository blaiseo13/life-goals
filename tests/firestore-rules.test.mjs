// Tests the REAL firestore.rules against the Firebase emulator. NOT run yet (needs Java + firebase-tools).
// One-time setup (about 250 MB; ask before installing):
//   1. Install Java 17+ (e.g. winget install EclipseAdoptium.Temurin.21.JDK)
//   2. From this folder: npm i -D firebase-tools @firebase/rules-unit-testing firebase
//   3. npx firebase emulators:exec --only firestore --project demo-lgc "node tests/firestore-rules.test.mjs"
// The offline mirror of these checks is tests/rules-mirror.test.js.
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc, collection, getDocs, writeBatch, Timestamp } from 'firebase/firestore';

const env = await initializeTestEnvironment({
  projectId: 'demo-lgc',
  firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 }
});
const CODE = 'a'.repeat(24);
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'users/A'), { name: 'A' });
  await setDoc(doc(db, 'users/A/books/b1'), { title: 'x' });
  await setDoc(doc(db, 'shared/A'), { name: 'A' });
  await setDoc(doc(db, 'users/A/friends/F'), { via: 'seed', name: 'F', since: 1 });
  await setDoc(doc(db, 'invites/' + CODE), { from: 'A', fromName: 'A', createdAt: 1, expiresAt: Timestamp.fromMillis(Date.now() + 7 * 864e5) });
});
const as = (uid) => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();

await assertSucceeds(getDoc(doc(as('A'), 'users/A')));
await assertFails(getDoc(doc(as('B'), 'users/A')));
await assertFails(getDocs(collection(as('F'), 'users/A/books')));
await assertSucceeds(getDoc(doc(as('F'), 'shared/A')));
await assertFails(getDoc(doc(as('B'), 'shared/A')));
await assertFails(getDocs(collection(as('A'), 'invites')));
await assertSucceeds(getDoc(doc(as('B'), 'invites/' + CODE)));
await assertFails(setDoc(doc(as('A'), 'shared/A'), { name: 'A', secret: 1 }));
// B accepts A's invite: both entries in one batch
const b = writeBatch(as('B'));
b.set(doc(as('B'), 'users/B/friends/A'), { via: CODE, name: 'A', since: 1 });
b.set(doc(as('B'), 'users/A/friends/B'), { via: CODE, name: 'B', since: 1 });
await assertSucceeds(b.commit());
await assertSucceeds(getDoc(doc(as('B'), 'shared/A')));
await assertFails(setDoc(doc(as('B'), 'users/A/friends/C'), { via: CODE, name: 'C', since: 1 }));
await assertFails(setDoc(doc(as('C'), 'users/A/friends/C'), { via: 'z'.repeat(24), name: 'C', since: 1 }));
await assertSucceeds(deleteDoc(doc(as('B'), 'users/A/friends/B')));
console.log('All emulator rule checks passed');
await env.cleanup();
