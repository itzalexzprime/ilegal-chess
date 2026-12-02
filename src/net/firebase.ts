/** Loaded only when someone plays online, so it stays out of the main bundle. */
import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, browserSessionPersistence, connectAuthEmulator, initializeAuth, signInAnonymously } from 'firebase/auth';
import { connectDatabaseEmulator, getDatabase, type Database } from 'firebase/database';
import { firebaseConfig, useEmulator } from './config';

export interface Connection {
  db: Database;
  uid: string;
}

let connection: Promise<Connection> | null = null;

export function connect(): Promise<Connection> {
  connection ??= (async () => {
    const app = initializeApp(firebaseConfig);
    // With the emulator each tab is its own player, so one machine can play both sides.
    const auth = initializeAuth(app, { persistence: useEmulator ? browserSessionPersistence : browserLocalPersistence });
    const db = getDatabase(app);
    if (useEmulator) {
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      connectDatabaseEmulator(db, '127.0.0.1', 9000);
    }
    await auth.authStateReady();
    const user = auth.currentUser ?? (await signInAnonymously(auth)).user;
    return { db, uid: user.uid };
  })();
  connection.catch(() => (connection = null));
  return connection;
}
