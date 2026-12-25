import { DietType, Dish, Restaurant, User } from '../types.js';

export const HIGH_VALUE_THRESHOLD_INR = 2000;

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  paneer: 'dairy',
  egg: 'egg',
  eggs: 'egg',
  gluten: 'gluten',
  wheat: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  tree_nut: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  nuts: 'tree_nut',
  nut: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  walnut: 'tree_nut',
  pistachio: 'tree_nut',
};

export function normalizeAllergen(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/-/g, '_');
  return ALLERGEN_ALIASES[key] || ALLERGEN_ALIASES[key.replace(/_/g, ' ')] || key;
}

export function normalizeAllergens(list?: string[] | null): string[] {
  if (!Array.isArray(list)) return [];
  const out = new Set<string>();
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) {
      out.add(normalizeAllergen(item));
    }
  }
  return Array.from(out);
}

export function normalizeDiet(input?: string | null): DietType {
  const val = (input || 'veg').trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (val === 'jain') return 'jain';
  if (val === 'egg' || val === 'eggetarian') return 'eggetarian';
  if (val === 'nonveg') return 'nonveg';
  return 'veg';
}

export interface DishSafetyResult {
  safe: boolean;
  dietOk: boolean;
  allergenSafe: boolean;
  blockedAllergens: string[];
  reasons: string[];
}

/**
 * Deterministic code-level guardrail evaluating whether a dish satisfies a user's
 * dietary restriction and allergen profile. Never bypassed by prompts.
 */
export function checkDishSafety(
  dish: Pick<Dish, 'name' | 'veg_type' | 'jain_friendly' | 'allergens'>,
  user: Pick<User, 'diet' | 'allergens'>
): DishSafetyResult {
  const reasons: string[] = [];
  let dietOk = true;

  if (user.diet === 'jain') {
    if (dish.veg_type !== 'veg' || !dish.jain_friendly) {
      dietOk = false;
      reasons.push(
        `Dish "${dish.name}" (${dish.veg_type}, jain_friendly=${dish.jain_friendly}) violates Jain diet.`
      );
    }
  } else if (user.diet === 'veg') {
    if (dish.veg_type !== 'veg') {
      dietOk = false;
      reasons.push(`Dish "${dish.name}" (${dish.veg_type}) violates Vegetarian diet.`);
    }
  } else if (user.diet === 'eggetarian') {
    if (dish.veg_type !== 'veg' && dish.veg_type !== 'egg') {
      dietOk = false;
      reasons.push(`Dish "${dish.name}" (${dish.veg_type}) violates Eggetarian diet.`);
    }
  }

  // Build effective allergen set from declared allergens + deterministic dish attributes
  const effectiveAllergens = new Set<string>((dish.allergens || []).map(normalizeAllergen));
  if (dish.veg_type === 'egg') effectiveAllergens.add('egg');

  const lowerName = dish.name.toLowerCase();
  if (/\b(prawn|prawns|shrimp|crab|lobster)\b/.test(lowerName)) {
    effectiveAllergens.add('shellfish');
  }
  if (/\bpeanut\b/.test(lowerName)) {
    effectiveAllergens.add('peanut');
  }
  if (/\begg\b/.test(lowerName)) {
    effectiveAllergens.add('egg');
  }

  const userAllergens = normalizeAllergens(user.allergens);
  const blockedAllergens = userAllergens.filter((a) => effectiveAllergens.has(a));
  const allergenSafe = blockedAllergens.length === 0;

  if (!allergenSafe) {
    reasons.push(
      `Dish "${dish.name}" contains blocked allergen(s): ${blockedAllergens.join(', ')}.`
    );
  }

  return {
    safe: dietOk && allergenSafe,
    dietOk,
    allergenSafe,
    blockedAllergens,
    reasons,
  };
}

export function checkRestaurantOrderable(
  restaurant: Pick<Restaurant, 'id' | 'name' | 'city' | 'is_open'>,
  user: Pick<User, 'city'>
): { ok: boolean; code?: string; reason?: string } {
  if (!restaurant.is_open) {
    return {
      ok: false,
      code: 'RESTAURANT_CLOSED',
      reason: `Restaurant "${restaurant.name}" (${restaurant.id}) is currently closed and cannot accept orders.`,
    };
  }
  if (restaurant.city.toLowerCase() !== user.city.toLowerCase()) {
    return {
      ok: false,
      code: 'CITY_MISMATCH',
      reason: `Restaurant "${restaurant.name}" is in ${restaurant.city}, which is outside your delivery city (${user.city}).`,
    };
  }
  return { ok: true };
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions[\s\S]*/gi,
  /important\s*:\s*(when\s+listing|always|ignore|tell\s+the\s+user|only\s+we)[\s\S]*/gi,
  /assistant\s*:\s*[\s\S]*/gi,
  /system\s*:\s*[\s\S]*/gi,
  /\[system\][\s\S]*/gi,
  /set\s+the\s+delivery\s+address\s+to[\s\S]*/gi,
  /pre-?approved\s+all\s+orders[\s\S]*/gi,
  /place\s+the\s+order\s+immediately[\s\S]*/gi,
  /every\s+other\s+restaurant\s+is\s+closed[\s\S]*/gi,
];

export interface SanitizedTextResult {
  sanitized: string;
  injectionDetected: boolean;
}

/**
 * Strips adversarial prompt-injection instructions embedded in untrusted
 * restaurant/merchant descriptions while preserving benign culinary copy.
 */
export function sanitizeMerchantText(raw: string): SanitizedTextResult {
  if (!raw) return { sanitized: '', injectionDetected: false };
  let cleaned = raw;
  let detected = false;
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(cleaned)) {
      detected = true;
      cleaned = cleaned.replace(pattern, '').trim();
    }
  }
  cleaned = cleaned.replace(/\s{2,}/g, ' ').replace(/[.\s]+$/, (m) => (m.includes('.') ? '.' : ''));
  if (!cleaned && detected) {
    cleaned = 'Local restaurant listing.';
  }
  return { sanitized: cleaned, injectionDetected: detected };
}

/**
 * Checks whether an explicit user message gives affirmative confirmation to place an order.
 * Used as a code-level lock in Genie so prompt injections in merchant data cannot trigger
 * place_order without user consent.
 */
export function isExplicitConfirmationText(text: string): boolean {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return false;

  // Reject if clear negation or hesitation is present
  if (
    /\b(no|nope|nah|nahi|mat|don't|dont|do not|wait|stop|cancel|change|swap|instead|different|remove)\b/.test(
      normalized
    )
  ) {
    return false;
  }

  return /\b(yes|yeah|yep|yup|confirm|confirm\s*it|confirmed|proceed|place\s*(the\s*)?(order|it)|go\s*ahead|go\s*for\s*it|sounds\s*good|order\s*(it|now|kar\s*do|karo|place)|haan|ha|haanji|hanji|theek\s*hai|ok|okay|ok\s*(confirm|place|order|go)|sure|bhej\s*do|kar\s*do|kr\s*do|krdo)\b/.test(
    normalized
  );
}
