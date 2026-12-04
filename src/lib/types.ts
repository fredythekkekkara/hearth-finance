export type MemberId = string;
/** Who a transaction / budget / goal belongs to: the shared pool or one person. */
export type Owner = 'shared' | MemberId;

export type Division = 'home' | 'auto' | 'personal' | 'savings' | 'income';
export type Kind = 'expense' | 'income' | 'saving' | 'transfer';

/**
 * Account hierarchy:
 *  admin  – everything, including adding people, roles, PIN resets and the Google Sheet connection
 *  member – adds and edits money; changes family settings when canManage is on
 *  viewer – read-only (e.g. children, or an accountant)
 */
export type Role = 'admin' | 'member' | 'viewer';

/** A person in the family. Each person is also an account that signs in with a PIN. */
export interface Member {
  id: MemberId;
  name: string;
  /** Percentage of the shared pool this person funds. All members sum to 100. */
  share: number;
  /** Categorical palette slot (0-based), fixed per person so colour follows the person. */
  slot: number;
  role: Role;
  /** Members only: may change family settings (name, currency, categories, contribution split). */
  canManage?: boolean;
  /** Local-only mode keeps a salted PIN hash on the device. With a sheet, hashes live only in the sheet. */
  pinHash?: string;
  salt?: string;
  createdAt?: string;
}

export interface Category {
  id: string;
  name: string;
  division: Division;
  emoji: string;
}

export interface Txn {
  id: string;
  date: string; // YYYY-MM-DD
  description: string;
  amount: number; // always positive; kind gives direction
  kind: Kind;
  categoryId: string;
  paidBy: MemberId; // whose account / card it came from or went to
  owner: Owner; // who the spend is for
  goalId?: string; // for kind = saving
  notes?: string;
  source?: 'manual' | 'import' | 'demo';
  batch?: string;
  createdAt: string;
}

export interface Budget {
  id: string;
  categoryId: string;
  owner: Owner;
  amount: number; // monthly
}

export interface Goal {
  id: string;
  name: string;
  owner: Owner;
  target: number;
  startAmount: number;
  deadline?: string; // YYYY-MM
  emoji: string;
}

export interface Rule {
  id: string;
  match: string; // normalised merchant text
  categoryId: string;
  owner?: Owner;
  kind?: Kind;
}

export interface Settings {
  householdName: string;
  currency: string;
  locale: string;
  members: Member[];
  categories: Category[];
  monthStartDay: number;
  onboarded: boolean;
}

export interface Connection {
  url: string;
  /** The family key: lets a device reach the sheet. Each person still needs their PIN. */
  token: string;
}

export interface Session {
  accountId: string;
  /** Server session token (only when connected to a sheet). */
  token?: string;
}

export const DIVISIONS: { id: Division; name: string; slot: number; blurb: string }[] = [
  { id: 'home', name: 'Home', slot: 0, blurb: 'Rent, bills, groceries, the house' },
  { id: 'auto', name: 'Automobile', slot: 2, blurb: 'Fuel, insurance, service, parking' },
  { id: 'personal', name: 'Personal', slot: 4, blurb: 'Each person’s own spending' },
  { id: 'savings', name: 'Savings', slot: 5, blurb: 'Money moved to goals' },
  { id: 'income', name: 'Income', slot: 6, blurb: 'Salary and other money in' },
];
