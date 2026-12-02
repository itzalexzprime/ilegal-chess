/** Firebase settings come from the build environment. See FIREBASE_SETUP.md. */
const env = (import.meta.env ?? {}) as Record<string, string | undefined>;

export const useEmulator = env.VITE_FIREBASE_EMULATOR === '1';

export const firebaseConfig = useEmulator
  ? { apiKey: 'demo-key', projectId: 'demo-ilegal', databaseURL: 'http://127.0.0.1:9000/?ns=demo-ilegal-default-rtdb' }
  : {
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      databaseURL: env.VITE_FIREBASE_DATABASE_URL,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      appId: env.VITE_FIREBASE_APP_ID,
    };

export const onlineConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.databaseURL);
