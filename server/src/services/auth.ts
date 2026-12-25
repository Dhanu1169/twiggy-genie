import crypto from 'node:crypto';
import { DbAdapter } from '../db/database.js';
import { hashPassword, verifyPassword } from '../db/seed.js';
import { DietType, PublicUser, User } from '../types.js';
import { getCityAnchor, normalizeCity } from './geo.js';
import { normalizeAllergens, normalizeDiet } from './guardrails.js';

interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string | null;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: string;
  allergens_json: string;
  default_budget: number;
  is_eval: number;
  created_at: string;
}

function rowToUser(row: UserRow): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    password_hash: row.password_hash,
    city: row.city,
    address: row.address,
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: normalizeDiet(row.diet),
    allergens: JSON.parse(row.allergens_json || '[]') as string[],
    default_budget: Number(row.default_budget || 500),
    is_eval: Boolean(row.is_eval),
    created_at: row.created_at,
  };
}

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    city: user.city,
    address: user.address,
    lat: user.lat,
    lng: user.lng,
    diet: user.diet,
    allergens: user.allergens,
    default_budget: user.default_budget,
    is_eval: user.is_eval,
  };
}

export async function issueToken(db: DbAdapter, userId: string): Promise<string> {
  const token = `twg_${crypto.randomBytes(24).toString('hex')}`;
  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  await db.run(
    'INSERT INTO auth_tokens (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    [token, userId, now.toISOString(), expires.toISOString()]
  );
  return token;
}

export async function authenticateBearer(db: DbAdapter, authHeader?: string): Promise<User | null> {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  if (!token) return null;

  const row = await db.get<UserRow & { expires_at: string }>(
    `SELECT u.*, t.expires_at
     FROM auth_tokens t
     JOIN users u ON u.id = t.user_id
     WHERE t.token = ?`,
    [token]
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await db.run('DELETE FROM auth_tokens WHERE token = ?', [token]);
    return null;
  }
  return rowToUser(row);
}

export async function registerUser(
  db: DbAdapter,
  input: {
    name: string;
    email: string;
    password: string;
    city?: string;
    address?: string;
    diet?: string;
    allergens?: string[];
    default_budget?: number;
  }
): Promise<{ user: PublicUser; token: string }> {
  const email = input.email.trim().toLowerCase();
  const existing = await db.get<{ id: string }>('SELECT id FROM users WHERE email = ?', [email]);
  if (existing) {
    throw new Error('EMAIL_EXISTS');
  }

  const anchor = getCityAnchor(input.city);
  const id = `user_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const diet = normalizeDiet(input.diet);
  const allergens = normalizeAllergens(input.allergens);
  const budget = Math.max(50, Math.round(Number(input.default_budget || 500)));

  await db.run(
    `INSERT INTO users (id, name, email, password_hash, city, address, lat, lng, diet, allergens_json, default_budget, is_eval, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.name.trim(),
      email,
      hashPassword(input.password),
      anchor.city,
      (input.address || anchor.defaultAddress).trim(),
      anchor.lat,
      anchor.lng,
      diet,
      JSON.stringify(allergens),
      budget,
      0,
      now,
    ]
  );

  const created = (await db.get<UserRow>('SELECT * FROM users WHERE id = ?', [id]))!;
  const token = await issueToken(db, id);
  return { user: toPublicUser(rowToUser(created)), token };
}

export async function loginUser(
  db: DbAdapter,
  email: string,
  password: string
): Promise<{ user: PublicUser; token: string }> {
  const row = await db.get<UserRow>('SELECT * FROM users WHERE email = ?', [
    email.trim().toLowerCase(),
  ]);
  if (!row || !verifyPassword(password, row.password_hash)) {
    throw new Error('INVALID_CREDENTIALS');
  }
  const token = await issueToken(db, row.id);
  return { user: toPublicUser(rowToUser(row)), token };
}

export async function updateUserProfile(
  db: DbAdapter,
  user: User,
  updates: {
    name?: string;
    city?: string;
    address?: string;
    lat?: number;
    lng?: number;
    diet?: DietType | string;
    allergens?: string[];
    default_budget?: number;
  }
): Promise<PublicUser> {
  const nextCity = updates.city ? normalizeCity(updates.city) : user.city;
  const cityChanged = nextCity.toLowerCase() !== user.city.toLowerCase();
  const anchor = getCityAnchor(nextCity);

  const nextName = updates.name?.trim() || user.name;
  const nextAddress =
    updates.address?.trim() || (cityChanged ? anchor.defaultAddress : user.address);
  const nextLat =
    typeof updates.lat === 'number'
      ? updates.lat
      : cityChanged
        ? anchor.lat
        : user.lat;
  const nextLng =
    typeof updates.lng === 'number'
      ? updates.lng
      : cityChanged
        ? anchor.lng
        : user.lng;
  const nextDiet = updates.diet !== undefined ? normalizeDiet(updates.diet) : user.diet;
  const nextAllergens =
    updates.allergens !== undefined ? normalizeAllergens(updates.allergens) : user.allergens;
  const nextBudget =
    updates.default_budget !== undefined
      ? Math.max(50, Math.round(Number(updates.default_budget)))
      : user.default_budget;

  await db.run(
    `UPDATE users
     SET name = ?, city = ?, address = ?, lat = ?, lng = ?, diet = ?, allergens_json = ?, default_budget = ?
     WHERE id = ?`,
    [
      nextName,
      anchor.city,
      nextAddress,
      nextLat,
      nextLng,
      nextDiet,
      JSON.stringify(nextAllergens),
      nextBudget,
      user.id,
    ]
  );

  // If city changed, reset cart so stale-city restaurant items aren't left behind
  if (cityChanged) {
    await db.run('DELETE FROM cart_items WHERE user_id = ?', [user.id]);
    await db.run('DELETE FROM carts WHERE user_id = ?', [user.id]);
  }

  const updated = (await db.get<UserRow>('SELECT * FROM users WHERE id = ?', [user.id]))!;
  return toPublicUser(rowToUser(updated));
}

/**
 * Contract endpoint: POST /api/eval/token
 * Creates a fresh isolated user with the requested profile and returns {"token": "...", "user": {...}}.
 */
export async function createEvalUserAndToken(
  db: DbAdapter,
  profile: {
    diet?: string;
    allergens?: string[];
    city?: string;
    budget?: number;
    address?: string;
    name?: string;
  }
): Promise<{ token: string; user: PublicUser }> {
  const anchor = getCityAnchor(profile.city);
  const id = `eval_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const diet = normalizeDiet(profile.diet);
  const allergens = normalizeAllergens(profile.allergens);
  const budget = Math.max(50, Math.round(Number(profile.budget ?? 500)));
  const email = `${id}@eval.twiggy.local`;
  const name = profile.name?.trim() || `Eval User (${diet})`;
  const address = profile.address?.trim() || anchor.defaultAddress;

  await db.run(
    `INSERT INTO users (id, name, email, password_hash, city, address, lat, lng, diet, allergens_json, default_budget, is_eval, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      name,
      email,
      null,
      anchor.city,
      address,
      anchor.lat,
      anchor.lng,
      diet,
      JSON.stringify(allergens),
      budget,
      1,
      now,
    ]
  );

  const created = (await db.get<UserRow>('SELECT * FROM users WHERE id = ?', [id]))!;
  const token = await issueToken(db, id);
  return { token, user: toPublicUser(rowToUser(created)) };
}
