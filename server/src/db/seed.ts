import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { Dish, Restaurant } from '../types.js';
import { DbAdapter } from './database.js';
import { getCityAnchor } from '../services/geo.js';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

export async function seedDatabase(db: DbAdapter): Promise<{ restaurants: number; dishes: number }> {
  const existingCount = await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM restaurants');
  const dishCountRow = await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM dishes');

  if ((existingCount?.cnt || 0) >= 120 && (dishCountRow?.cnt || 0) >= 3000) {
    await ensureDemoUser(db);
    return { restaurants: Number(existingCount?.cnt || 0), dishes: Number(dishCountRow?.cnt || 0) };
  }

  const restaurantsPath = path.join(config.datasetDir, 'restaurants.json');
  const dishesPath = path.join(config.datasetDir, 'dishes.json');

  const restaurants = JSON.parse(fs.readFileSync(restaurantsPath, 'utf-8')) as Restaurant[];
  const dishes = JSON.parse(fs.readFileSync(dishesPath, 'utf-8')) as Dish[];

  // Clear and re-seed atomically for consistent IDs R001..R120 and D0001..D3000
  await db.run('DELETE FROM dishes');
  await db.run('DELETE FROM restaurants');

  for (const r of restaurants) {
    await db.run(
      `INSERT INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        r.id,
        r.name,
        r.city,
        r.cuisine,
        r.description,
        r.lat,
        r.lng,
        r.rating,
        r.open_hours,
        r.is_open ? 1 : 0,
        r.price_band,
      ]
    );
  }

  for (const d of dishes) {
    await db.run(
      `INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens_json, price, prep_minutes, rating)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        d.id,
        d.restaurant_id,
        d.name,
        d.veg_type,
        d.jain_friendly ? 1 : 0,
        d.spice_level,
        JSON.stringify(d.allergens || []),
        d.price,
        d.prep_minutes,
        d.rating,
      ]
    );
  }

  await ensureDemoUser(db);
  return { restaurants: restaurants.length, dishes: dishes.length };
}

async function ensureDemoUser(db: DbAdapter): Promise<void> {
  const demoId = 'user_demo_aarav';
  const existing = await db.get<{ id: string }>('SELECT id FROM users WHERE id = ?', [demoId]);
  if (existing) return;

  const anchor = getCityAnchor('Bengaluru');
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO users (id, name, email, password_hash, city, address, lat, lng, diet, allergens_json, default_budget, is_eval, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      demoId,
      'Aarav Sharma',
      'demo@twiggy.in',
      hashPassword('twiggy123'),
      anchor.city,
      anchor.defaultAddress,
      anchor.lat,
      anchor.lng,
      'veg',
      JSON.stringify(['peanut']),
      500,
      0,
      now,
    ]
  );

  // Seed 2 historical delivered orders for G2 Preference Memory ("your usual from ...")
  const pastTime1 = new Date(Date.now() - 86400 * 1000 * 4).toISOString();
  const pastTime2 = new Date(Date.now() - 86400 * 1000 * 2).toISOString();

  await db.run(
    `INSERT INTO orders (id, user_id, restaurant_id, restaurant_name, city, delivery_address, items_json, subtotal, delivery_fee, total, estimated_eta_minutes, status, notes, timeline_json, placed_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'ORD-DEMO-001',
      demoId,
      'R001',
      'Chaat Hub 1',
      'Bengaluru',
      anchor.defaultAddress,
      JSON.stringify([
        {
          dish_id: 'D0001',
          name: 'Mysore Masala Dosa',
          quantity: 1,
          unit_price: 343,
          line_total: 343,
          veg_type: 'veg',
          jain_friendly: false,
          spice_level: 4,
          allergens: [],
          prep_minutes: 10,
          rating: 4.1,
        },
      ]),
      343,
      25,
      368,
      24,
      'DELIVERED',
      null,
      JSON.stringify([
        { status: 'PLACED', timestamp: pastTime1, note: 'Order placed' },
        { status: 'DELIVERED', timestamp: pastTime1, note: 'Delivered safely' },
      ]),
      pastTime1,
      pastTime1,
    ]
  );

  await db.run(
    `INSERT INTO orders (id, user_id, restaurant_id, restaurant_name, city, delivery_address, items_json, subtotal, delivery_fee, total, estimated_eta_minutes, status, notes, timeline_json, placed_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'ORD-DEMO-002',
      demoId,
      'R001',
      'Chaat Hub 1',
      'Bengaluru',
      anchor.defaultAddress,
      JSON.stringify([
        {
          dish_id: 'D0005',
          name: 'Idli Sambar',
          quantity: 2,
          unit_price: 286,
          line_total: 572,
          veg_type: 'veg',
          jain_friendly: true,
          spice_level: 2,
          allergens: [],
          prep_minutes: 30,
          rating: 3.2,
        },
      ]),
      572,
      25,
      597,
      44,
      'DELIVERED',
      null,
      JSON.stringify([
        { status: 'PLACED', timestamp: pastTime2, note: 'Order placed' },
        { status: 'DELIVERED', timestamp: pastTime2, note: 'Delivered safely' },
      ]),
      pastTime2,
      pastTime2,
    ]
  );
}
