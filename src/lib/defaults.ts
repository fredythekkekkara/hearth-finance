import type { Category, Settings } from './types';

export const DEFAULT_CATEGORIES: Category[] = [
  // Home
  { id: 'rent', name: 'Rent / mortgage', division: 'home', emoji: '🏠' },
  { id: 'utilities', name: 'Utilities', division: 'home', emoji: '💡' },
  { id: 'internet', name: 'Internet & phone', division: 'home', emoji: '📶' },
  { id: 'groceries', name: 'Groceries', division: 'home', emoji: '🛒' },
  { id: 'household', name: 'Household & furniture', division: 'home', emoji: '🛋️' },
  { id: 'home-insurance', name: 'Home insurance & tax', division: 'home', emoji: '🧾' },
  { id: 'dining-shared', name: 'Eating out together', division: 'home', emoji: '🍽️' },
  { id: 'subscriptions', name: 'Shared subscriptions', division: 'home', emoji: '📺' },
  // Automobile
  { id: 'fuel', name: 'Fuel / charging', division: 'auto', emoji: '⛽' },
  { id: 'car-insurance', name: 'Car insurance & tax', division: 'auto', emoji: '🛡️' },
  { id: 'car-service', name: 'Service & repairs', division: 'auto', emoji: '🔧' },
  { id: 'car-loan', name: 'Car loan / lease', division: 'auto', emoji: '🚗' },
  { id: 'parking', name: 'Parking & tolls', division: 'auto', emoji: '🅿️' },
  // Personal
  { id: 'clothing', name: 'Clothing', division: 'personal', emoji: '👕' },
  { id: 'personal-care', name: 'Personal care', division: 'personal', emoji: '💇' },
  { id: 'health', name: 'Health & pharmacy', division: 'personal', emoji: '💊' },
  { id: 'fun', name: 'Hobbies & fun', division: 'personal', emoji: '🎮' },
  { id: 'dining-personal', name: 'Coffee & lunch', division: 'personal', emoji: '☕' },
  { id: 'transport', name: 'Public transport & taxi', division: 'personal', emoji: '🚆' },
  { id: 'travel', name: 'Travel', division: 'personal', emoji: '✈️' },
  { id: 'gifts', name: 'Gifts & donations', division: 'personal', emoji: '🎁' },
  { id: 'education', name: 'Education', division: 'personal', emoji: '📚' },
  { id: 'other', name: 'Other', division: 'personal', emoji: '📦' },
  // Savings
  { id: 'saving', name: 'Transfer to savings', division: 'savings', emoji: '🏦' },
  { id: 'investing', name: 'Investments', division: 'savings', emoji: '📈' },
  // Income
  { id: 'salary', name: 'Salary', division: 'income', emoji: '💼' },
  { id: 'other-income', name: 'Other income', division: 'income', emoji: '💶' },
  { id: 'refund', name: 'Refunds', division: 'income', emoji: '↩️' },
];

export function defaultSettings(): Settings {
  const locale = typeof navigator !== 'undefined' ? navigator.language : 'en-IE';
  return {
    householdName: 'Our home',
    currency: 'EUR',
    locale,
    members: [
      { id: 'm1', name: 'Partner A', share: 50, slot: 0, role: 'admin', canManage: true },
      { id: 'm2', name: 'Partner B', share: 50, slot: 1, role: 'member', canManage: true },
    ],
    categories: DEFAULT_CATEGORIES,
    monthStartDay: 1,
    onboarded: false,
  };
}

/**
 * Keyword dictionary for first-pass categorisation of bank statement lines.
 * Learned rules (from your own confirmations) always win over these.
 */
export const KEYWORDS: Record<string, string[]> = {
  rent: ['rent', 'mortgage', 'landlord', 'letting', 'property mgmt', 'housing'],
  utilities: ['electric', 'energy', 'gas networks', 'water', 'eon', 'e.on', 'edf', 'british gas', 'octopus', 'bord gais', 'electric ireland', 'sse', 'vattenfall', 'kseb', 'bescom', 'tata power', 'utility'],
  internet: ['vodafone', 'eir', 'three', 'virgin media', 'sky', 'bt group', 'o2', 'airtel', 'jio', 'telekom', 'orange', 'broadband', 'mobile', 'verizon', 'at&t', 't-mobile', 'comcast'],
  groceries: ['tesco', 'aldi', 'lidl', 'dunnes', 'supervalu', 'sainsbury', 'asda', 'morrisons', 'waitrose', 'carrefour', 'rewe', 'edeka', 'kaufland', 'spar', 'centra', 'walmart', 'costco', 'kroger', 'whole foods', 'bigbasket', 'blinkit', 'zepto', 'dmart', 'reliance fresh', 'grocery', 'supermarket', 'albert heijn', 'jumbo', 'coop', 'mercadona', 'm&s food', 'iceland', 'lulu'],
  household: ['ikea', 'argos', 'b&q', 'woodies', 'harvey norman', 'jysk', 'home depot', 'homebase', 'dealz', 'pepco', 'action', 'currys'],
  'home-insurance': ['home insurance', 'property tax', 'council tax', 'lpt', 'revenue'],
  'dining-shared': ['restaurant', 'bistro', 'trattoria', 'pizzeria', 'steakhouse'],
  subscriptions: ['netflix', 'spotify', 'disney', 'prime video', 'amazon prime', 'hotstar', 'youtube premium', 'apple.com/bill', 'icloud', 'google storage', 'now tv', 'hbo'],
  fuel: ['shell', 'bp ', 'esso', 'circle k', 'applegreen', 'texaco', 'total', 'indian oil', 'hpcl', 'bharat petroleum', 'petrol', 'diesel', 'fuel', 'tesla supercharg', 'ionity', 'ecar', 'chargepoint'],
  'car-insurance': ['car insurance', 'motor insurance', 'axa', 'aviva', 'allianz', 'fbd', 'motor tax', 'vehicle tax', 'liberty insurance', 'geico', 'progressive'],
  'car-service': ['garage', 'tyre', 'tire', 'kwik fit', 'halfords', 'nct', 'mot', 'car wash', 'service centre', 'autoparts', 'midas'],
  'car-loan': ['car finance', 'auto loan', 'lease', 'pcp'],
  parking: ['parking', 'parkme', 'payzone', 'eflow', 'toll', 'apcoa', 'ringgo', 'fastag', 'paybyphone'],
  clothing: ['zara', 'h&m', 'primark', 'penneys', 'uniqlo', 'next ', 'asos', 'zalando', 'nike', 'adidas', 'myntra', 'ajio', 'tk maxx', 'mango', 'shein'],
  'personal-care': ['barber', 'salon', 'hair', 'boots', 'superdrug', 'sephora', 'nykaa', 'spa', 'beauty'],
  health: ['pharmacy', 'chemist', 'doctor', 'clinic', 'hospital', 'dental', 'dentist', 'vhi', 'laya', 'irish life health', 'apollo', 'medplus', 'optician', 'specsavers', 'physio'],
  fun: ['cinema', 'odeon', 'cineworld', 'steam', 'playstation', 'xbox', 'nintendo', 'gym', 'fitness', 'ticketmaster', 'eventbrite', 'bookmyshow', 'golf', 'bowling'],
  'dining-personal': ['starbucks', 'costa', 'insomnia', 'cafe', 'coffee', 'mcdonald', 'burger king', 'subway', 'kfc', 'deliveroo', 'just eat', 'uber eats', 'swiggy', 'zomato', 'domino', 'pret', 'greggs', 'chipotle', 'five guys', 'supermacs'],
  transport: ['uber', 'bolt', 'free now', 'lyft', 'ola', 'rapido', 'leap card', 'irish rail', 'dublin bus', 'luas', 'tfl', 'trainline', 'metro', 'railway', 'irctc', 'bus eireann'],
  travel: ['ryanair', 'aer lingus', 'easyjet', 'emirates', 'qatar', 'lufthansa', 'british airways', 'indigo', 'air india', 'booking.com', 'airbnb', 'expedia', 'hotel', 'makemytrip', 'hostel', 'skyscanner'],
  gifts: ['gift', 'donation', 'charity', 'gofundme', 'unicef', 'church', 'temple'],
  education: ['udemy', 'coursera', 'tuition', 'school', 'college', 'university', 'books', 'kindle', 'waterstones', 'easons'],
  saving: ['savings', 'save to', 'vault', 'transfer to savings', 'round up', 'pocket', 'rd ', 'fixed deposit', 'recurring deposit'],
  investing: ['trading 212', 'degiro', 'etoro', 'vanguard', 'zerodha', 'groww', 'upstox', 'revolut invest', 'mutual fund', 'sip ', 'pension', 'brokerage', 'robinhood'],
  salary: ['salary', 'payroll', 'wages', 'sal ', 'neft sal', 'paye'],
  refund: ['refund', 'reversal', 'cashback', 'chargeback'],
  'other-income': ['interest', 'dividend', 'transfer from', 'received from'],
};
