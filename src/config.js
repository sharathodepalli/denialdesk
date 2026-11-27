/* DenialDesk — Firebase config + cloud model name.
   Values verbatim from the original app.js (project denialdesk-test).
   The Firebase web apiKey is a public web key, not a service-account key.
   No AppCheck debug-token VALUE lives anywhere in this codebase: the debug
   provider is enabled in index.html (classic script, localhost only). */
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyD4msBP8-4-vZhlFYBCFrPrEKkU1DISprQ",
  authDomain: "denialdesk-test.firebaseapp.com",
  projectId: "denialdesk-test",
  storageBucket: "denialdesk-test.firebasestorage.app",
  messagingSenderId: "780457782204",
  appId: "1:780457782204:web:6d81f5d941b987e04519b9"
};
export const CLOUD_MODEL = "gemini-4-hydrogen"; // cloud model name, verified in Firebase console/docs 2026-11-18; do NOT use gemini-2.5 (deprecated). NOT a "Flash" model — do not call it Flash.
