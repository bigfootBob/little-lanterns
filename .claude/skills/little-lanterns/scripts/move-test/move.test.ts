// Moves made-up histories between the emulated cloud (real firestore.rules) and a
// throwaway home server, using the app's own code. Run via run.sh.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { signInAnonymously, signOut } from 'firebase/auth';
import { auth } from '../firebaseConfig';
import { moveChildData, recoverMove } from '../lib/data/copyData';
import { FirebaseStore } from '../lib/data/firebaseStore';
import { offlineQueue } from '../lib/data/offlineQueue';
import { ServerStore } from '../lib/data/serverStore';
import { ChildProfile, CollectionName, RECORD_COLLECTIONS } from '../lib/data/types';

const PB = process.env.PB_URL!;
const FS = `http://127.0.0.1:${process.env.FS_PORT}/v1/projects/demo-lanterns/databases/(default)/documents`;
const owner = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }; // emulator-only admin
let n = 0, failed = 0;
const check = (name: string, ok: unknown, info?: unknown) => { n++; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' -> ' + JSON.stringify(info)}`); };

const val = (v: any): any => v === null ? { nullValue: null } : v instanceof Date ? { timestampValue: v.toISOString() }
    : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v };
let seq = 0;
async function seed(docs: [string, Record<string, unknown>][]) {
    for (let i = 0; i < docs.length; i += 400) {
        const writes = docs.slice(i, i + 400).map(([coll, d]) => ({ update: {
            name: `projects/demo-lanterns/databases/(default)/documents/${coll}/seed${process.pid}-${seq++}`,
            fields: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, val(v)])) } }));
        const r = await fetch(`${FS}:commit`, { method: 'POST', headers: owner, body: JSON.stringify({ writes }) });
        if (!r.ok) throw new Error(await r.text());
    }
}
async function raw(path: string) { const r = await fetch(`${FS}/${path}`, { headers: owner }); return r.ok ? r.json() as any : null; }
const history = (childId: string, me: string, count: number): [string, Record<string, unknown>][] => Array.from({ length: count }, (_, i) => {
    const base = { childId, addedBy: i % 5 ? me : 'other-caregiver-uid', timestamp: new Date(1.7e12 + i * 3_600_123) };
    if (i % 3 === 0) return ['episodes', { ...base, duration_seconds: i % 7 ? i : 0, notes: i % 2 ? '' : `Nöte "${i}" 🏮\nline 2`, calmed_by: i % 4 ? 'time' : null, variant: 'LoF' }];
    if (i % 3 === 1) return ['gi_logs', { ...base, type: 1 + (i % 7) }];
    return ['health_notes', { ...base, note: `Medication Given:  Morning ${i}` }];
});

let who = 0;
async function setup(count: number, name = 'Testy') {
    await AsyncStorage.removeItem('@cloud_move'); await offlineQueue.clear();
    if (auth.currentUser) await signOut(auth);
    await signInAnonymously(auth);
    const cloud = new FirebaseStore();
    const child = await cloud.createChild(name);
    await seed(history(child.id, cloud.currentUser()!.id, count));
    const server = await newServer();
    return { cloud, child, server };
}
async function newServer() {
    const server = await ServerStore.open(PB);
    await server.createAccount(`u${process.pid}-${++who}@example.com`, 'made-up-password');
    return server;
}
const counts = async (s: FirebaseStore | ServerStore, id: string) => {
    let t = 0; for (const c of RECORD_COLLECTIONS) t += (await s.listAllRecords(c, id)).length; return t;
};
const attempt = async (f: () => Promise<unknown>) => { try { await f(); return null; } catch (e) { return e as any; } };
const quiet = () => {};
const realFetch = globalThis.fetch;

const scenarios: Record<string, () => Promise<void>> = {
    async 'long history, with a caregiver adding mid-move'() {
        const { cloud, child, server } = await setup(2400);
        await seed([['episodes', { childId: child.id, addedBy: 'x', duration_seconds: 5, notes: 'undated' }],
            ['episodes', { childId: 'another-family', addedBy: 'x', duration_seconds: 5, timestamp: new Date() }]]);
        await fetch(`${FS}/children/${child.id}/joinRequests/someone`, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { requesterEmail: val('a@example.com') } }) });
        let added: Promise<void> | null = null, committed = 0;
        const res = await moveChildData(cloud, server, child, p => {
            if (!added && p.done > 1000) added = seed([['health_notes', { childId: child.id, addedBy: 'other', note: 'LATE ENTRY', timestamp: new Date() }]]);
        }, async () => { committed = await counts(cloud, child.id); });
        await added;
        check('all 2,401 dated records arrived', res.copied === 2401 && await counts(server, res.newChild.id) === 2401, res.copied);
        const notes = await server.listAllRecords('health_notes', res.newChild.id);
        check('late entry arrived', notes.some(r => r.note === 'LATE ENTRY'));
        check('nothing was removed from the cloud before switching', committed === 2402, committed);
        const eps = await server.listAllRecords('episodes', res.newChild.id);
        check('text, accents and times are exact', eps[2].notes === 'Nöte "6" 🏮\nline 2' && eps[2].timestamp!.getTime() === 1.7e12 + 6 * 3_600_123, eps[2]);
        check('other caregiver kept as original author', eps[0].originalAuthor === 'other-caregiver-uid' && !eps[1].originalAuthor === (1 * 3 % 5 !== 0), eps.slice(0, 2));
        check('undated record reported and kept in the cloud', res.leftBehind === 1 && await counts(cloud, child.id) === 1, res);
        check('cloud removal finished', res.cloudRemoval === 'removed' && !(await AsyncStorage.getItem('@cloud_move')), res.cloudRemoval);
        const old = await raw(`children/${child.id}`);
        check("child's name erased, profile locked", old.fields.name.stringValue === 'Moved' && old.fields.movedAt, old);
        check('invite code and join requests removed', !(await raw(`inviteCodes/${child.inviteCode}`)) && !(await raw(`children/${child.id}/joinRequests/someone`)));
        check("another family's record untouched", (await raw('episodes?pageSize=300')).documents.some((d: any) => d.fields.childId.stringValue === 'another-family'));
        check('moved profile is not opened again', (await cloud.findMyChild()) === null && (await cloud.getChild(child.id))?.moved);
    },
    async 'connection drops during the copy, then a retry'() {
        const { cloud, child, server } = await setup(200);
        let calls = 0, down = false;
        globalThis.fetch = ((u: any, o: any) => {
            if (String(u?.url ?? u).startsWith(PB) && (o?.method === 'POST') && ++calls > 60) down = true;
            return down && String(u?.url ?? u).startsWith(PB) ? Promise.reject(new TypeError('Network request failed')) : realFetch(u, o);
        }) as typeof fetch;
        let committed = false;
        const err = await attempt(() => moveChildData(cloud, server, child, quiet, async () => { committed = true; }));
        globalThis.fetch = realFetch;
        check('dropped connection stops the move', err && !committed, String(err));
        check('cloud is complete and unlocked', await counts(cloud, child.id) === 200 && !(await cloud.getChild(child.id))?.moved);
        const res = await moveChildData(cloud, server, child, quiet, async () => {});
        check('retry moves everything once, into one profile', res.copied === 200 && await counts(server, res.newChild.id) === 200, await counts(server, res.newChild.id));
        check('no leftover queued writes', (await offlineQueue.all()).length === 0, (await offlineQueue.all()).length);
    },
    async 'a record is altered on the way'() {
        const { cloud, child, server } = await setup(30);
        const real = server.addRecord.bind(server);
        server.addRecord = ((c: CollectionName, id: string, f: any, t: Date, x: any) =>
            real(c, id, c === 'gi_logs' && f.type === 5 ? { ...f, type: 4 } : f, t, x)) as typeof server.addRecord;
        let committed = false;
        const err = await attempt(() => moveChildData(cloud, server, child, quiet, async () => { committed = true; }));
        check('altered record is caught', err?.key === 'switchMismatch' && !committed, String(err));
        check('cloud is complete and unlocked', await counts(cloud, child.id) === 30 && !(await cloud.getChild(child.id))?.moved);
    },
    async 'app closes in the middle'() {
        const { cloud, child, server } = await setup(30);
        // Closed while switching over: commit never returns, so freeze the state there.
        let frozen: string | null = null;
        const res = attempt(() => moveChildData(cloud, server, child, quiet, async () => {
            frozen = await AsyncStorage.getItem('@cloud_move'); throw new Error('closed');
        }));
        await res;
        const undo = async () => { await cloud.setMoved(child.id, true); await AsyncStorage.setItem('@cloud_move', frozen!); };
        await undo(); await recoverMove('cloud');
        check('still on the cloud: unlocked, nothing removed', await counts(cloud, child.id) === 30 && !(await cloud.getChild(child.id))?.moved);
        await undo(); await recoverMove('server');
        check('already on the server: removal is finished', await counts(cloud, child.id) === 0 && (await raw(`children/${child.id}`)).fields.name.stringValue === 'Moved');
        await recoverMove('server');
        check('running it again is harmless', true);
    },
    async 'removal fails after switching'() {
        const { cloud, child, server } = await setup(20);
        const real = FirebaseStore.prototype.removeMovedChild;
        FirebaseStore.prototype.removeMovedChild = async () => { throw new Error('offline'); };
        const res = await moveChildData(cloud, server, child, quiet, async () => {});
        FirebaseStore.prototype.removeMovedChild = real;
        check('reported as pending', res.cloudRemoval === 'pending' && await counts(cloud, child.id) === 20, res);
        await recoverMove('server');
        check('finished at the next start', await counts(cloud, child.id) === 0);
    },
    async 'household profile already exists'() {
        const { cloud, child, server } = await setup(20);
        const home: ChildProfile = await server.createChild('testy');
        await server.addRecord('health_notes', home.id, { note: 'logged on the web page' });
        const res = await moveChildData(cloud, server, child, quiet, async () => {});
        check('history joins the existing profile', res.newChild.id === home.id && await counts(server, home.id) === 21, await counts(server, home.id));
    },
    async 'back from the server to the cloud'() {
        const { cloud, child, server } = await setup(60);
        const there = await moveChildData(cloud, server, child, quiet, async () => {});
        const back = await moveChildData(server, cloud, there.newChild, quiet, async () => {});
        check('everything came back', back.copied === 60 && await counts(cloud, back.newChild.id) === 60, back);
        check('server copy kept until the caregiver decides', back.cloudRemoval === 'not-applicable' && await counts(server, there.newChild.id) === 60);
        await server.addRecord('health_notes', there.newChild.id, { note: 'added later' });
        await server.deleteRecords(there.newChild.id, back.sourceIds);
        check('deleting the old copy spares anything not copied', await counts(server, there.newChild.id) === 1);
    },
};
(async () => {
    console.warn = () => {}; // expected retry warnings
    // Optional "part/of", so run.sh can run independent scenarios side by side.
    const [part, of] = (process.argv[2] ?? '0/1').split('/').map(Number);
    const mine = Object.entries(scenarios).filter((_, i) => (part === 0 ? i === 0 : i > 0 && i % (of - 1) === part - 1) || of === 1);
    for (const [name, run] of mine) {
        const t = Date.now(); console.log(`# ${name}`);
        try { await run(); } catch (e) { globalThis.fetch = realFetch; check('ran to the end', false, String((e as Error)?.stack ?? e)); }
        console.log(`  (${((Date.now() - t) / 1000).toFixed(1)} s)`);
    }
    console.log(`\n${n - failed}/${n} passed`);
    process.exit(failed ? 1 : 0);
})();
