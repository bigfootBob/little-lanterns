// Behaviour tests for firestore.rules. Run via test-rules.sh, which starts the
// Firestore emulator under an offline demo project and sets FIRESTORE_EMULATOR_HOST.
// Add a case for every rule change: the attack it blocks AND the flow it must allow.
const path = require('path');
const { createRequire } = require('module');
const repoRoot = path.resolve(__dirname, '../../../..');
const r = createRequire(path.join(repoRoot, 'package.json'));
const { initializeApp } = r('firebase/app');
const F = r('firebase/firestore');

const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8089').split(':');
const PROJECT = process.env.GCLOUD_PROJECT || 'demo-lanterns';

let n = 0;
function client(uid, email, verified = true) {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo' }, `app${n++}`);
  const db = F.getFirestore(app);
  const token = uid ? { user_id: uid, sub: uid, ...(email ? { email, email_verified: verified } : {}) } : undefined;
  F.connectFirestoreEmulator(db, host, Number(port), token ? { mockUserToken: token } : undefined);
  return db;
}

let pass = 0, fail = 0;
async function check(label, shouldSucceed, fn) {
  let ok;
  try { await fn(); ok = true; } catch (e) { ok = false; if (e.code !== 'permission-denied') console.log('   (', e.code, e.message.split('\n')[0], ')'); }
  const good = ok === shouldSucceed;
  good ? pass++ : fail++;
  console.log(`${good ? 'PASS' : 'FAIL'}  ${shouldSucceed ? 'allow' : 'deny '}  ${label}`);
}
const expectAllowed = (label, fn) => check(label, true, fn);
const expectDenied = (label, fn) => check(label, false, fn);

(async () => {
  const alice = client('alice', 'alice@example.com');   // caregiver of child A
  const mallory = client('mallory', 'mallory@example.com'); // outsider with own child M
  const anon = client('anonuser');                       // anonymous, no email
  const legacy = client('legacy');                       // has pre-child records

  const codeA = 'LL-ABCDEFGH', codeM = 'LL-MMMMMMMM';
  const childA = F.doc(F.collection(alice, 'children'));
  const childM = F.doc(F.collection(mallory, 'children'));
  const base = (uid, code) => ({ name: 'Kid', inviteCode: code, caregivers: [uid], createdBy: uid, createdAt: F.serverTimestamp() });

  await expectAllowed('alice creates child A', () => F.setDoc(childA, base('alice', codeA)));
  await expectAllowed('mallory creates child M', () => F.setDoc(F.doc(mallory, 'children', childM.id), base('mallory', codeM)));
  await expectDenied('create child with bad invite code format', () => F.setDoc(F.doc(F.collection(alice, 'children')), base('alice', 'abc')));
  await expectDenied('create child with extra field', () => F.setDoc(F.doc(F.collection(alice, 'children')), { ...base('alice', 'LL-ZZZZZZZZ'), admin: true }));

  // children list
  await expectAllowed('alice lists own children (array-contains)', () => F.getDocs(F.query(F.collection(alice, 'children'), F.where('caregivers', 'array-contains', 'alice'))));
  await expectDenied('mallory lists all children', () => F.getDocs(F.collection(mallory, 'children')));
  await expectDenied('mallory searches by invite code', () => F.getDocs(F.query(F.collection(mallory, 'children'), F.where('inviteCode', '==', codeA))));

  // invite codes
  await expectAllowed('alice registers her code', () => F.setDoc(F.doc(alice, 'inviteCodes', codeA), { childId: childA.id, createdBy: 'alice' }));
  await expectDenied('mallory registers a code pointing at child A', () => F.setDoc(F.doc(mallory, 'inviteCodes', 'LL-HIJACKED'), { childId: childA.id, createdBy: 'mallory' }));
  await expectDenied('alice squats a code not on her child', () => F.setDoc(F.doc(alice, 'inviteCodes', 'LL-SQUATTED'), { childId: childA.id, createdBy: 'alice' }));
  await expectDenied('mallory overwrites alice\'s code', () => F.setDoc(F.doc(mallory, 'inviteCodes', codeA), { childId: childM.id, createdBy: 'mallory' }));
  await expectAllowed('mallory looks up a code by exact value', () => F.getDoc(F.doc(mallory, 'inviteCodes', codeA)));
  await expectDenied('mallory lists invite codes', () => F.getDocs(F.collection(mallory, 'inviteCodes')));

  // join requests
  const jr = (db, uid, email) => F.setDoc(F.doc(db, 'children', childA.id, 'joinRequests', uid), { uid, requesterEmail: email, requestedAt: F.serverTimestamp() });
  await expectAllowed('mallory requests to join with her real email', () => jr(mallory, 'mallory', 'mallory@example.com'));
  await expectDenied('mallory requests posing as grandma', () => jr(mallory, 'mallory', 'grandma@example.com'));
  await expectDenied('anonymous user requests to join', () => jr(anon, 'anonuser', null));
  await expectDenied('unverified email requests to join', () => jr(client('unv', 'unv@example.com', false), 'unv', 'unv@example.com'));
  await expectDenied('mallory approves herself', () => F.updateDoc(F.doc(mallory, 'children', childA.id), { caregivers: F.arrayUnion('mallory') }));
  await expectAllowed('alice lists join requests', () => F.getDocs(F.collection(alice, 'children', childA.id, 'joinRequests')));

  // child updates
  await expectAllowed('alice renames child', () => F.updateDoc(F.doc(alice, 'children', childA.id), { name: 'Rylee' }));
  await expectDenied('alice rewrites createdBy', () => F.updateDoc(F.doc(alice, 'children', childA.id), { createdBy: 'someone' }));
  await expectDenied('alice swaps invite code', () => F.updateDoc(F.doc(alice, 'children', childA.id), { inviteCode: 'LL-NEWCODE2' }));

  // health data
  const ep = (uid, childId, extra = {}) => ({ childId, addedBy: uid, duration_seconds: 60, notes: 'n', calmed_by: 'music', timestamp: F.serverTimestamp(), ...extra });
  const epA = F.doc(F.collection(alice, 'episodes'));
  await expectAllowed('alice logs an episode for child A', () => F.setDoc(epA, ep('alice', childA.id)));
  await expectDenied('alice logs episode attributed to someone else', () => F.setDoc(F.doc(F.collection(alice, 'episodes')), ep('bob', childA.id)));
  await expectDenied('alice logs a 10,000-char note', () => F.setDoc(F.doc(F.collection(alice, 'episodes')), ep('alice', childA.id, { notes: 'x'.repeat(10000) })));
  await expectDenied('mallory writes into child A', () => F.setDoc(F.doc(F.collection(mallory, 'episodes')), ep('mallory', childA.id)));
  const epM = F.doc(F.collection(mallory, 'episodes'));
  await expectAllowed('mallory logs on her own child', () => F.setDoc(epM, ep('mallory', childM.id)));
  await expectDenied('mallory moves her record into child A', () => F.updateDoc(epM, { childId: childA.id }));
  await expectDenied('mallory reads child A episode', () => F.getDoc(F.doc(mallory, 'episodes', epA.id)));
  await expectAllowed('alice edits her note', () => F.updateDoc(F.doc(alice, 'episodes', epA.id), { notes: 'edited' }));
  await expectDenied('alice changes addedBy on a record', () => F.updateDoc(F.doc(alice, 'episodes', epA.id), { addedBy: 'bob' }));
  await expectAllowed('alice reads child A episodes (childId query)', () => F.getDocs(F.query(F.collection(alice, 'episodes'), F.where('childId', '==', childA.id))));
  await expectAllowed('alice deletes her episode', () => F.deleteDoc(F.doc(alice, 'episodes', epA.id)));

  // moving to a home server: a locked profile takes nothing new
  const childDoc = (db) => F.doc(db, 'children', childA.id);
  await expectDenied('mallory locks child A', () => F.updateDoc(childDoc(mallory), { movedAt: F.serverTimestamp() }));
  await expectDenied('alice deletes her code while not moving', () => F.deleteDoc(F.doc(alice, 'inviteCodes', codeA)));
  await expectDenied('alice locks with a made-up time', () => F.updateDoc(childDoc(alice), { movedAt: new Date(0) }));
  await expectAllowed('alice locks child A', () => F.updateDoc(childDoc(alice), { movedAt: F.serverTimestamp() }));
  for (const coll of ['episodes', 'gi_logs', 'health_notes']) {
    await expectDenied(`alice adds to locked child (${coll})`, () => F.addDoc(F.collection(alice, coll), { childId: childA.id, addedBy: 'alice', timestamp: F.serverTimestamp() }));
  }
  await expectDenied('join request for locked child', () => jr(client('carol', 'carol@example.com'), 'carol', 'carol@example.com'));
  await expectDenied('mallory deletes alice\'s code', () => F.deleteDoc(F.doc(mallory, 'inviteCodes', codeA)));
  await expectDenied('mallory unlocks child A', () => F.updateDoc(childDoc(mallory), { movedAt: F.deleteField() }));
  await expectAllowed('alice erases the name on the locked child', () => F.updateDoc(childDoc(alice), { name: 'Moved' }));
  await expectAllowed('alice unlocks child A (move failed)', () => F.updateDoc(childDoc(alice), { movedAt: F.deleteField() }));
  await expectAllowed('alice adds again after unlocking', () => F.addDoc(F.collection(alice, 'episodes'), ep('alice', childA.id)));
  await F.updateDoc(childDoc(alice), { movedAt: F.serverTimestamp() });
  await expectAllowed('alice deletes her code after locking', () => F.deleteDoc(F.doc(alice, 'inviteCodes', codeA)));

  // Legacy (userId-only) records can't be created through the rules, so only the
  // read/query side of the legacy path is tested here.
  await expectAllowed('legacy user queries own legacy records', () => F.getDocs(F.query(F.collection(legacy, 'gi_logs'), F.where('userId', '==', 'legacy'))));
  await expectDenied('mallory queries legacy user\'s records', () => F.getDocs(F.query(F.collection(mallory, 'gi_logs'), F.where('userId', '==', 'legacy'))));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
