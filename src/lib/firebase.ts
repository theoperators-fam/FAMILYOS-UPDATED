import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

export async function applyAuthPersistence(keepSignedIn: boolean) {
  await setPersistence(
    auth,
    keepSignedIn ? browserLocalPersistence : browserSessionPersistence
  );
}

export function getOrCreateDeviceId(): string {
  const key = 'familyos.device_id.v1';
  try {
    const existing = localStorage.getItem(key);
    if (existing && existing.length >= 8) return existing;
    const generated =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(key, generated);
    return generated;
  } catch {
    return `dev-ephemeral-${Date.now()}`;
  }
}

export function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent;
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Safari / Browser on macOS';
  if (/iPhone|iPad/i.test(ua)) return 'Mobile Browser on iOS';
  if (/Android/i.test(ua)) return 'Mobile Browser on Android';
  if (/Windows/i.test(ua)) return 'Desktop Browser on Windows';
  if (/Linux/i.test(ua)) return 'Desktop Browser on Linux';
  return 'Web Browser';
}

export {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
};
