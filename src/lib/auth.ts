import type { Member, Role } from './types';

export const PIN_RE = /^\d{4,6}$/;

export const newSalt = () => {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
};

/** Hex SHA-256 of `${salt}:${pin}` — the Apps Script backend computes exactly the same. */
export async function hashPin(pin: string, salt: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${pin}`));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export async function pinFields(pin: string) {
  const salt = newSalt();
  return { salt, pinHash: await hashPin(pin, salt) };
}

export const ROLES: { id: Role; name: string; does: string }[] = [
  { id: 'admin', name: 'Admin', does: 'Everything: add and remove people, change roles, reset PINs, connect the Google Sheet.' },
  { id: 'member', name: 'Member', does: 'Import statements, add and edit transactions, budgets and goals. Can change family settings when allowed.' },
  { id: 'viewer', name: 'Viewer', does: 'Sees everything, changes nothing. Good for children.' },
];

export const roleName = (r: Role) => ROLES.find((x) => x.id === r)?.name ?? r;

export interface Perms {
  me?: Member;
  isAdmin: boolean;
  /** add/edit transactions, budgets, goals, import */
  canWrite: boolean;
  /** family settings: name, currency, categories, contribution split */
  canManage: boolean;
}

export function permsFor(me?: Member): Perms {
  const isAdmin = me?.role === 'admin';
  return {
    me,
    isAdmin,
    canWrite: !!me && me.role !== 'viewer',
    canManage: isAdmin || (me?.role === 'member' && me.canManage !== false),
  };
}

/** Strip secrets before a member object leaves the device or is shown around the app. */
export const publicMember = ({ pinHash: _h, salt: _s, ...m }: Member): Member => m;
