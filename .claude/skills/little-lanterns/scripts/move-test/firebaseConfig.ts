import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
const app = initializeApp({ projectId: 'demo-lanterns', apiKey: 'demo' }); // "demo-" can never reach a real project
export const auth = getAuth(app);
connectAuthEmulator(auth, `http://127.0.0.1:${process.env.AUTH_PORT}`, { disableWarnings: true });
export const db = getFirestore(app);
connectFirestoreEmulator(db, '127.0.0.1', Number(process.env.FS_PORT));
