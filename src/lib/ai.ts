/**
 * Categorising statement lines with Claude Haiku.
 *
 * Safety by construction:
 *  - Claude only *labels* lines. Amounts, dates, descriptions and the number of lines never come from
 *    the model: each answer is matched to an existing line by its index and only the labels are applied.
 *  - Lines already left out (duplicates, the other side of a transfer) are never sent and never changed,
 *    so nothing can be counted twice.
 *  - Every label is checked against the family's real categories, people and transfer types; anything
 *    unknown is ignored and the line keeps its current suggestion. Each line still needs your tick.
 */
import { kindFor } from './categorize';
import { type BankAccount, type Category, type Kind, type Member, type Owner } from './types';

export const AI_MODEL = 'claude-haiku-5-5';
export const AI_CHUNK = 120; // lines per request

export interface AiLine {
  i: number;
  date: string;
  description: string;
  signed: number;
}

export interface AiContext {
  account: BankAccount;
  accounts: BankAccount[];
  members: Member[];
  categories: Category[];
  currency: string;
}

export interface AiLabel {
  i: number;
  type: 'spending' | 'income' | 'saving' | 'transfer';
  category: string;
  owner: string;
  transfer_with: string;
  note: string;
}

export interface AiRequest {
  system: string;
  user: string;
  schema: Record<string, unknown>;
}

const DIV_FOR: Record<AiLabel['type'], string[]> = {
  spending: ['home', 'auto', 'personal'],
  income: ['income'],
  saving: ['savings'],
  transfer: [],
};

export function buildRequest(lines: AiLine[], ctx: AiContext): AiRequest {
  const me = ctx.account.owner;
  const name = (id: string) => (id === 'shared' ? 'the joint (shared) account' : ctx.members.find((m) => m.id === id)?.name ?? id);
  const payers = ctx.members.filter((m) => m.role !== 'viewer');
  const people = ctx.members.map((m) => `- ${m.id}: ${m.name}${m.role === 'viewer' ? ' (a child or dependant; owns personal spending, pays nothing in)' : ''}`).join('\n');
  const accounts = ctx.accounts.map((a) => `- ${a.name} (${a.kind}, ${a.owner === 'shared' ? 'joint' : `belongs to ${name(a.owner)}`})${a.hints ? `; shows on statements as: ${a.hints}` : ''}`).join('\n');
  const cats = ctx.categories.map((c) => `- ${c.id}: ${c.name} [${c.division}]`).join('\n');

  const system = `You categorise bank statement lines for a family's shared budgeting app. You only choose labels; you never change amounts or dates.

The family:
${people}

Their bank accounts:
${accounts}

Categories (id: name [division]):
${cats}

This statement is from "${ctx.account.name}", which ${me === 'shared' ? 'is the joint account' : `belongs to ${name(me)} (id ${me})`}. Amounts are in ${ctx.currency}; negative means money left the account, positive means money came in.

For each line choose:
- type:
  - "spending": money paid to a shop, company or person outside the family.
  - "income": salary, benefits, interest, refunds, money from people outside the family.
  - "saving": money moved into a savings or investment account or pot.
  - "transfer": money moved between the family's own accounts, to or from a family member, into or out of the joint account, or a credit card repayment. Transfers are not income and not spending. Any line naming another of the accounts above, or a family member, is a transfer.
- category: a category id from the list. Spending needs a home, auto or personal category; income needs an income category; saving needs a savings category. For transfers use "none".
- owner: who the spending is for. Use "shared" for household costs (rent, utilities, groceries, the car, shared subscriptions, eating out together) and the person's id for personal spending (clothes, personal care, their own coffee and lunches, hobbies). For income and saving use ${me === 'shared' ? '"shared"' : `"${me}"`}. For transfers use ${me === 'shared' ? '"shared"' : `"${me}"`}.
- transfer_with: for transfers only, who is on the other side: "own" (another account of the same owner, including paying off their credit card), "joint" (the joint account), or a family member's id. For other types use "none".
- note: at most 8 words saying why, e.g. "Supermarket" or "Paid into joint account".

When unsure between spending categories, prefer the closest match over "other". Return one entry per line, using each line's i exactly once.`;

  const user = `Statement lines (i | date | amount | description):\n${lines.map((l) => `${l.i} | ${l.date} | ${l.signed.toFixed(2)} | ${l.description}`).join('\n')}`;

  const memberIds = ctx.members.map((m) => m.id);
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['lines'],
    properties: {
      lines: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['i', 'type', 'category', 'owner', 'transfer_with', 'note'],
          properties: {
            i: { type: 'integer' },
            type: { type: 'string', enum: ['spending', 'income', 'saving', 'transfer'] },
            category: { type: 'string', enum: [...ctx.categories.map((c) => c.id), 'none'] },
            owner: { type: 'string', enum: ['shared', ...memberIds] },
            transfer_with: { type: 'string', enum: ['none', 'own', 'joint', ...payers.map((m) => m.id)] },
            note: { type: 'string' },
          },
        },
      },
    },
  };
  return { system, user, schema };
}

/** Text to paste into Claude yourself (no API key needed). */
export function copyText(req: AiRequest) {
  return `${req.system}

${req.user}

Reply with only a JSON object, no other text, in exactly this shape:
{"lines":[{"i":0,"type":"spending","category":"groceries","owner":"shared","transfer_with":"none","note":"Supermarket"}]}`;
}

/** Pull the JSON object out of a pasted reply (tolerates code fences and chatter around it). */
export function parseReply(text: string): { lines: unknown[] } {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('No JSON found in the reply. Paste Claude’s whole answer.');
  let data: unknown;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error('The reply isn’t valid JSON. Ask Claude to reply with only the JSON object, then paste again.');
  }
  const lines = (data as { lines?: unknown }).lines;
  if (!Array.isArray(lines)) throw new Error('The reply has no "lines" list.');
  return { lines };
}

export interface Labelled {
  categoryId: string;
  kind: Kind;
  paidBy: string;
  owner: Owner;
  note: string;
}

/**
 * Turn Claude's labels into line updates, keyed by line index. Only lines in `allowed` can change,
 * each at most once, and only to labels that exist in this family. Direction comes from the amount's
 * sign, never from the model.
 */
export function interpret(
  raw: unknown[],
  allowed: Map<number, { signed: number }>,
  ctx: AiContext,
  transferWith: (party: string, signed: number, me: string) => Partial<Labelled>,
): { updates: Map<number, Labelled>; ignored: number } {
  const me = ctx.account.owner;
  const catById = new Map(ctx.categories.map((c) => [c.id, c]));
  const memberIds = new Set(ctx.members.map((m) => m.id));
  const updates = new Map<number, Labelled>();
  let ignored = 0;
  for (const item of raw) {
    const l = item as Partial<AiLabel>;
    const line = typeof l.i === 'number' ? allowed.get(l.i) : undefined;
    if (!line || updates.has(l.i!) || !l.type || !(l.type in DIV_FOR)) { ignored++; continue; }
    const note = typeof l.note === 'string' ? l.note.slice(0, 80) : '';
    if (l.type === 'transfer') {
      const party = l.transfer_with === 'joint' ? 'joint' : l.transfer_with && memberIds.has(l.transfer_with) && l.transfer_with !== me ? l.transfer_with : 'own';
      if (me === 'shared' && party === 'joint') { ignored++; continue; }
      updates.set(l.i!, { ...(transferWith(party, line.signed, me) as Labelled), note });
      continue;
    }
    // The amount's sign decides direction; the model can't turn money out into income or the reverse.
    if (l.type === 'saving' && line.signed > 0) {
      updates.set(l.i!, { ...(transferWith('own', line.signed, me) as Labelled), note });
      continue;
    }
    if (l.type === 'income' && line.signed < 0) { ignored++; continue; }
    if (l.type === 'spending' && line.signed > 0) {
      if (!catById.has('refund')) { ignored++; continue; }
      updates.set(l.i!, { categoryId: 'refund', kind: 'income', paidBy: me, owner: me, note: note || 'Refund' });
      continue;
    }
    const cat = l.category ? catById.get(l.category) : undefined;
    if (!cat || !DIV_FOR[l.type].includes(cat.division)) { ignored++; continue; }
    const owner: Owner = l.type === 'spending' ? (l.owner === 'shared' || (l.owner && memberIds.has(l.owner)) ? l.owner! : me) : me;
    updates.set(l.i!, { categoryId: cat.id, kind: kindFor(cat, line.signed), paidBy: me, owner, note });
  }
  return { updates, ignored };
}


/* ------------------------------------------------------------------ calling Claude */

const DEVICE_KEY = 'hearth-claude-key';
export const deviceKey = {
  get: () => localStorage.getItem(DEVICE_KEY) ?? '',
  set: (k: string) => (k ? localStorage.setItem(DEVICE_KEY, k.trim()) : localStorage.removeItem(DEVICE_KEY)),
};

/** Straight from this browser, with a key kept on this device only. */
export async function callWithDeviceKey(req: AiRequest, apiKey: string): Promise<string> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  // The key is the user's own, typed into their own browser and kept only there.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  try {
    const res = await client.messages.create({
      model: AI_MODEL,
      max_tokens: 16000,
      system: req.system,
      messages: [{ role: 'user', content: req.user }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: req.schema } },
    });
    if (res.stop_reason === 'refusal') throw new Error('Claude declined to categorise these lines. Categorise them by hand.');
    if (res.stop_reason === 'max_tokens') throw new Error('The answer was cut off. Try again; Hearth sends fewer lines at a time.');
    return res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error('Claude didn’t accept the API key. Check it in Settings → Claude categorising.');
    if (e instanceof Anthropic.PermissionDeniedError) throw new Error('This API key isn’t allowed to use Claude Haiku. Check the key’s workspace in the Claude Console.');
    if (e instanceof Anthropic.RateLimitError) throw new Error('Claude is busy or your API limit is reached. Wait a minute and try again.');
    if (e instanceof Anthropic.APIConnectionError) throw new Error('Couldn’t reach Claude. Check your internet connection.');
    if (e instanceof Anthropic.APIError) throw new Error(`Claude returned an error: ${e.message}`);
    throw e;
  }
}
