import { STORAGE_KEYS } from './constants';

export function getConfiguredAdminPin(): string {
  return String(import.meta.env.VITE_ADMIN_PIN ?? '').trim();
}

export function verifyAdminPin(input: string): boolean {
  const expected = getConfiguredAdminPin();
  const candidate = String(input ?? '').trim();
  if (!expected || !candidate) return false;
  if (candidate.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= candidate.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

export function loadAdminUnlocked(): boolean {
  if (!getConfiguredAdminPin()) return false;
  try {
    return localStorage.getItem(STORAGE_KEYS.adminUnlocked) === 'true';
  } catch {
    return false;
  }
}

export function saveAdminUnlocked(unlocked: boolean): void {
  try {
    if (unlocked && getConfiguredAdminPin()) {
      localStorage.setItem(STORAGE_KEYS.adminUnlocked, 'true');
    } else {
      localStorage.removeItem(STORAGE_KEYS.adminUnlocked);
    }
  } catch {
    // Storage unavailable
  }
}
