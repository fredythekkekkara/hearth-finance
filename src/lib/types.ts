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
  /** Bank account the line came from (BankAccount.id). */
  account?: string;
  /** For a transfer whose other side appeared on a second statement: that line was left out as a duplicate. */
  link?: string;
  createdAt: string;
}

export interface Budget {
  id: string;
  categoryId: string;
  owner: Owner;
  amount: number; // monthly
  /**
   * 'YYYY-MM': this line applies to that month only and overrides the default for the same category + owner.
   * Empty: the default, used by every month that has no line of its own. An override of 0 removes the line for that month.
   */
  month?: string;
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
  /** Everyone's bank accounts, so transfers between them can be recognised. */
  accounts?: BankAccount[];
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

export type AccountKind = 'current' | 'savings' | 'card' | 'cash';

export interface BankAccount {
  id: string;
  name: string;
  /** A person, or 'shared' for a joint account. */
  owner: Owner;
  kind: AccountKind;
  /** Comma-separated words that show up on statements when money moves to or from this account (bank name, last digits, nickname). */
  hints: string;
  /** Savings accounts: money moved in counts toward this goal. */
  goalId?: string;
}

/**
 * Transfers are neither income nor spending. Their categoryId says what kind:
 *  own-transfer  – between accounts of the same person (or paying off your own credit card)
 *  settle-up     – a family transfer: paidBy gave money to owner (counts in fair share)
 *  pool-deposit  – paidBy put money into a joint account (funds the shared pool)
 */
export const TRANSFER = { own: 'own-transfer', family: 'settle-up', pool: 'pool-deposit' } as const;
export type TransferType = keyof typeof TRANSFER;
export const TRANSFER_INFO: Record<string, { name: string; emoji: string; effect: string }> = {
  'own-transfer': { name: 'Between own accounts', emoji: '⇄', effect: 'Not income and not spending. The spending shows up on the statement of the account it went to.' },
  'settle-up': { name: 'Family transfer', emoji: '🤝', effect: 'Money given to a family member. Counts in fair share as the giver paying the receiver.' },
  'pool-deposit': { name: 'Into the joint account', emoji: '🏦', effect: 'Funds the shared pool. Spending from the joint account is credited to whoever put the money in.' },
};
export const isTransferCat = (id: string) => id in TRANSFER_INFO;
