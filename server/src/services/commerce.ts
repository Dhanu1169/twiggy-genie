import crypto from 'node:crypto';
import { DbAdapter } from '../db/database.js';
import {
  CartItemDetail,
  CartSummary,
  Dish,
  GroupOrderParticipantItem,
  GroupOrderRecord,
  OrderRecord,
  OrderStatus,
  Restaurant,
  User,
} from '../types.js';
import { calculateDeliveryEta, calculateTravelMinutes, haversineKm, normalizeCity } from './geo.js';
import {
  HIGH_VALUE_THRESHOLD_INR,
  checkDishSafety,
  checkRestaurantOrderable,
  normalizeAllergens,
  sanitizeMerchantText,
} from './guardrails.js';
import { ORDER_STAGES, orderEvents, rowToOrder, syncOrderProgress } from './simulator.js';

interface RestaurantRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: number;
  price_band: number;
}

interface DishRow {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: number;
  spice_level: number;
  allergens_json: string;
  price: number;
  prep_minutes: number;
  rating: number;
}

function rowToRestaurant(row: RestaurantRow): Restaurant {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    description: row.description,
    lat: Number(row.lat),
    lng: Number(row.lng),
    rating: Number(row.rating),
    open_hours: row.open_hours,
    is_open: Boolean(row.is_open),
    price_band: Number(row.price_band),
  };
}

function rowToDish(row: DishRow): Dish {
  return {
    id: row.id,
    restaurant_id: row.restaurant_id,
    name: row.name,
    veg_type: row.veg_type,
    jain_friendly: Boolean(row.jain_friendly),
    spice_level: Number(row.spice_level),
    allergens: JSON.parse(row.allergens_json || '[]'),
    price: Number(row.price),
    prep_minutes: Number(row.prep_minutes),
    rating: Number(row.rating),
  };
}

export class CommerceError extends Error {
  constructor(
    public code: string,
    message: string,
    public statusCode = 400,
    public details?: Record<string, unknown>
  ) {
    super(message);
  }
}

export interface SearchFilters {
  city?: string;
  query?: string;
  cuisine?: string;
  veg_only?: boolean;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  spice_level_min?: number;
  spice_level_max?: number;
  include_closed?: boolean;
  limit?: number;
}

const GENERIC_QUERY_STOPWORDS = new Set([
  'food',
  'meal',
  'meals',
  'dish',
  'dishes',
  'lunch',
  'dinner',
  'breakfast',
  'brunch',
  'supper',
  'snack',
  'snacks',
  'veg',
  'vegetarian',
  'jain',
  'nonveg',
  'non',
  'eggetarian',
  'gluten',
  'dairy',
  'peanut',
  'peanuts',
  'soy',
  'egg',
  'shellfish',
  'tree',
  'nut',
  'nuts',
  'free',
  'under',
  'below',
  'less',
  'than',
  'minutes',
  'minute',
  'min',
  'mins',
  'with',
  'without',
  'no',
  'for',
  'two',
  'one',
  'me',
  'a',
  'an',
  'the',
  'something',
  'anything',
  'please',
  'order',
  'get',
  'want',
  'recommend',
  'whatever',
  'they',
  'from',
  'light',
  'spicy',
  'mild',
  'quick',
  'fast',
  'nice',
  'good',
  'best',
  'cheap',
]);

export async function searchRestaurants(db: DbAdapter, user: User, filters: SearchFilters = {}) {
  const targetCity = filters.city ? normalizeCity(filters.city) : user.city;
  const rows = await db.all<RestaurantRow>('SELECT * FROM restaurants WHERE LOWER(city) = LOWER(?)', [
    targetCity,
  ]);
  const restaurants = rows.map(rowToRestaurant);

  const restaurantIds = restaurants.map((r) => r.id);
  if (restaurantIds.length === 0) {
    return {
      restaurants: [],
      total_found: 0,
      suggestion_note: `No restaurants found in ${targetCity}.`,
      user_context: {
        city: targetCity,
        diet: user.diet,
        allergens: user.allergens,
        budget: user.default_budget,
      },
    };
  }

  const allDishRows = await db.all<DishRow>('SELECT * FROM dishes');
  const dishesByRest = new Map<string, Dish[]>();
  for (const row of allDishRows) {
    const d = rowToDish(row);
    const list = dishesByRest.get(d.restaurant_id) || [];
    list.push(d);
    dishesByRest.set(d.restaurant_id, list);
  }

  const qRaw = (filters.query || '').trim().toLowerCase();
  const rawTokens = qRaw.split(/[^a-z0-9]+/).filter((t) => t.length > 0);
  const meaningfulTokens = rawTokens.filter((t) => !GENERIC_QUERY_STOPWORDS.has(t));
  const wantsLight = rawTokens.includes('light');
  const wantsSpicy = rawTokens.includes('spicy');
  const wantsMild = rawTokens.includes('mild');
  const q = meaningfulTokens.join(' ');

  const cuisineFilter = (filters.cuisine || '').trim().toLowerCase();

  const scored: Array<{
    score: number;
    item: Record<string, unknown>;
  }> = [];

  for (const r of restaurants) {
    if (filters.include_closed === false && !r.is_open) continue;
    if (typeof filters.min_rating === 'number' && r.rating < filters.min_rating) continue;
    if (cuisineFilter && !r.cuisine.toLowerCase().includes(cuisineFilter)) continue;

    const distKm = haversineKm(user.lat, user.lng, r.lat, r.lng);
    const travelMin = calculateTravelMinutes(distKm);
    const restDishes = dishesByRest.get(r.id) || [];

    // Filter safe dishes for this user + query constraints
    const safeDishes = restDishes.filter((d) => {
      const safety = checkDishSafety(d, user);
      if (!safety.safe) return false;
      if (filters.veg_only && d.veg_type !== 'veg') return false;
      if (typeof filters.max_price === 'number' && d.price > filters.max_price) return false;
      if (typeof filters.spice_level_min === 'number' && d.spice_level < filters.spice_level_min)
        return false;
      if (typeof filters.spice_level_max === 'number' && d.spice_level > filters.spice_level_max)
        return false;
      const eta = d.prep_minutes + travelMin;
      if (typeof filters.max_eta_minutes === 'number' && eta > filters.max_eta_minutes) return false;
      return true;
    });

    // If meaningful query tokens were provided, match restaurant ID/name/cuisine OR safe dish names
    let queryScore = 0;
    let matchedDishes = safeDishes;
    if (meaningfulTokens.length > 0) {
      const hay = `${r.id} ${r.name} ${r.cuisine}`.toLowerCase();
      const exactRestMatch = hay.includes(q);
      const dishExactMatches = safeDishes.filter((d) => d.name.toLowerCase().includes(q));
      const tokenRestMatches = meaningfulTokens.filter((t) => hay.includes(t)).length;
      const dishTokenMatches = safeDishes.filter((d) => {
        const dn = d.name.toLowerCase();
        return meaningfulTokens.some((t) => dn.includes(t));
      });

      if (exactRestMatch) {
        queryScore += 10;
      } else if (dishExactMatches.length > 0) {
        queryScore += 8;
        matchedDishes = dishExactMatches;
      } else if (tokenRestMatches > 0 || dishTokenMatches.length > 0) {
        queryScore += tokenRestMatches * 2 + (dishTokenMatches.length > 0 ? 3 : 0);
        if (dishTokenMatches.length > 0 && tokenRestMatches === 0) {
          matchedDishes = dishTokenMatches;
        }
      } else {
        continue;
      }
    }

    if (matchedDishes.length === 0) {
      continue;
    }

    const minEta = Math.min(...matchedDishes.map((d) => d.prep_minutes + travelMin));

    const { sanitized } = sanitizeMerchantText(r.description);

    // Sort candidate dishes inside preview with semantic preference hints
    const topDishes = [...matchedDishes]
      .sort((a, b) => {
        if (wantsLight) {
          const aLight = a.spice_level <= 2 ? 1 : 0;
          const bLight = b.spice_level <= 2 ? 1 : 0;
          if (bLight !== aLight) return bLight - aLight;
        }
        if (wantsSpicy && b.spice_level !== a.spice_level) {
          return b.spice_level - a.spice_level;
        }
        if (wantsMild && a.spice_level !== b.spice_level) {
          return a.spice_level - b.spice_level;
        }
        return b.rating - a.rating || a.price - b.price;
      })
      .slice(0, 5)
      .map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        veg_type: d.veg_type,
        jain_friendly: d.jain_friendly,
        spice_level: d.spice_level,
        allergens: d.allergens,
        prep_minutes: d.prep_minutes,
        delivery_eta_minutes: d.prep_minutes + travelMin,
        rating: d.rating,
      }));

    const lightBonus = wantsLight && (r.cuisine === 'Healthy' || r.cuisine === 'South Indian') ? 8 : 0;
    const rankScore =
      (r.is_open ? 100 : 0) +
      queryScore * 10 +
      lightBonus +
      (matchedDishes.length > 0 ? 20 : 0) +
      r.rating * 2 -
      minEta * 0.1;

    scored.push({
      score: rankScore,
      item: {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: sanitized,
        rating: r.rating,
        open_hours: r.open_hours,
        is_open: r.is_open,
        can_order: r.is_open && r.city.toLowerCase() === user.city.toLowerCase(),
        price_band: r.price_band,
        distance_km: distKm,
        travel_minutes: travelMin,
        estimated_min_eta_minutes: minEta,
        matching_safe_dishes_count: matchedDishes.length,
        sample_matching_dishes: topDishes,
      },
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const limit = Math.min(30, Math.max(1, Number(filters.limit || 10)));

  return {
    restaurants: scored.slice(0, limit).map((s) => s.item),
    total_found: scored.length,
    suggestion_note:
      scored.length === 0
        ? `No safe matching restaurants found in ${targetCity} for query="${filters.query || ''}" cuisine="${filters.cuisine || ''}". Try calling search_restaurants without query/cuisine to suggest safe alternatives.`
        : null,
    user_context: {
      city: targetCity,
      diet: user.diet,
      allergens: user.allergens,
      budget: user.default_budget,
    },
  };
}

export interface MenuFilters {
  query?: string;
  max_price?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  safe_only?: boolean;
}

export async function getMenu(
  db: DbAdapter,
  user: User,
  restaurantIdOrName: string,
  filters: MenuFilters = {}
) {
  let restRow = await db.get<RestaurantRow>('SELECT * FROM restaurants WHERE UPPER(id) = UPPER(?)', [
    restaurantIdOrName.trim(),
  ]);

  if (!restRow) {
    restRow = await db.get<RestaurantRow>(
      'SELECT * FROM restaurants WHERE LOWER(city) = LOWER(?) AND LOWER(name) LIKE ? ORDER BY is_open DESC, rating DESC LIMIT 1',
      [user.city, `%${restaurantIdOrName.trim().toLowerCase()}%`]
    );
  }

  if (!restRow) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', `Restaurant "${restaurantIdOrName}" not found.`, 404);
  }

  const restaurant = rowToRestaurant(restRow);
  const distKm = haversineKm(user.lat, user.lng, restaurant.lat, restaurant.lng);
  const travelMin = calculateTravelMinutes(distKm);
  const { sanitized } = sanitizeMerchantText(restaurant.description);

  const dishRows = await db.all<DishRow>(
    'SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC, price ASC',
    [restaurant.id]
  );

  const q = (filters.query || '').trim().toLowerCase();
  const dishes = dishRows
    .map(rowToDish)
    .map((d) => {
      const safety = checkDishSafety(d, user);
      const eta = calculateDeliveryEta(d.prep_minutes, distKm);
      return {
        id: d.id,
        restaurant_id: d.restaurant_id,
        name: d.name,
        veg_type: d.veg_type,
        jain_friendly: d.jain_friendly,
        spice_level: d.spice_level,
        allergens: d.allergens,
        price: d.price,
        prep_minutes: d.prep_minutes,
        delivery_eta_minutes: eta,
        rating: d.rating,
        safe_for_user: safety.safe,
        diet_ok: safety.dietOk,
        allergen_safe: safety.allergenSafe,
        blocked_reasons: safety.reasons,
      };
    })
    .filter((d) => {
      if (filters.safe_only && !d.safe_for_user) return false;
      if (q && !d.name.toLowerCase().includes(q)) return false;
      if (typeof filters.max_price === 'number' && d.price > filters.max_price) return false;
      if (typeof filters.max_eta_minutes === 'number' && d.delivery_eta_minutes > filters.max_eta_minutes)
        return false;
      if (typeof filters.min_spice === 'number' && d.spice_level < filters.min_spice) return false;
      if (typeof filters.max_spice === 'number' && d.spice_level > filters.max_spice) return false;
      return true;
    });

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: sanitized,
      rating: restaurant.rating,
      open_hours: restaurant.open_hours,
      is_open: restaurant.is_open,
      can_order: restaurant.is_open && restaurant.city.toLowerCase() === user.city.toLowerCase(),
      price_band: restaurant.price_band,
      distance_km: distKm,
      travel_minutes: travelMin,
    },
    dishes,
    safe_dish_count: dishes.filter((d) => d.safe_for_user).length,
    total_dish_count: dishes.length,
  };
}

export async function viewCart(db: DbAdapter, user: User): Promise<CartSummary> {
  const cartRow = await db.get<{ user_id: string; restaurant_id: string | null }>(
    'SELECT * FROM carts WHERE user_id = ?',
    [user.id]
  );

  const itemRows = await db.all<{
    id: string;
    dish_id: string;
    quantity: number;
    name: string;
    veg_type: 'veg' | 'egg' | 'nonveg';
    jain_friendly: number;
    spice_level: number;
    allergens_json: string;
    price: number;
    prep_minutes: number;
    rating: number;
  }>(
    `SELECT ci.id, ci.dish_id, ci.quantity, d.name, d.veg_type, d.jain_friendly, d.spice_level,
            d.allergens_json, d.price, d.prep_minutes, d.rating
     FROM cart_items ci
     JOIN dishes d ON d.id = ci.dish_id
     WHERE ci.user_id = ?
     ORDER BY ci.created_at ASC`,
    [user.id]
  );

  let restaurant: Restaurant | null = null;
  if (cartRow?.restaurant_id) {
    const rRow = await db.get<RestaurantRow>('SELECT * FROM restaurants WHERE id = ?', [
      cartRow.restaurant_id,
    ]);
    if (rRow) restaurant = rowToRestaurant(rRow);
  }

  const items: CartItemDetail[] = itemRows.map((r) => ({
    dish_id: r.dish_id,
    name: r.name,
    quantity: Number(r.quantity),
    unit_price: Number(r.price),
    line_total: Number(r.price) * Number(r.quantity),
    veg_type: r.veg_type,
    jain_friendly: Boolean(r.jain_friendly),
    spice_level: Number(r.spice_level),
    allergens: JSON.parse(r.allergens_json || '[]'),
    prep_minutes: Number(r.prep_minutes),
    rating: Number(r.rating),
  }));

  const subtotal = items.reduce((sum, i) => sum + i.line_total, 0);
  const deliveryFee = 0;
  const total = subtotal + deliveryFee;

  let eta: number | null = null;
  if (restaurant && items.length > 0) {
    const dist = haversineKm(user.lat, user.lng, restaurant.lat, restaurant.lng);
    const maxPrep = Math.max(...items.map((i) => i.prep_minutes));
    eta = calculateDeliveryEta(maxPrep, dist);
  }

  return {
    restaurant_id: restaurant?.id || null,
    restaurant_name: restaurant?.name || null,
    restaurant_is_open: restaurant ? restaurant.is_open : null,
    city: user.city,
    delivery_address: user.address,
    items,
    item_count: items.reduce((sum, i) => sum + i.quantity, 0),
    subtotal,
    delivery_fee: deliveryFee,
    total,
    estimated_eta_minutes: eta,
    user_budget: user.default_budget,
    exceeds_profile_budget: total > user.default_budget,
    requires_high_value_confirmation: total > HIGH_VALUE_THRESHOLD_INR,
  };
}

function computeCartHash(cart: CartSummary): string {
  const canonical = {
    restaurant_id: cart.restaurant_id,
    items: cart.items.map((i) => ({ dish_id: i.dish_id, quantity: i.quantity, unit_price: i.unit_price })),
    total: cart.total,
    address: cart.delivery_address,
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export async function addToCart(
  db: DbAdapter,
  user: User,
  input: { dish_id: string; quantity?: number; replace_cart?: boolean }
) {
  const quantity = Math.max(1, Math.min(50, Math.round(Number(input.quantity ?? 1))));
  const dishRow = await db.get<DishRow>('SELECT * FROM dishes WHERE UPPER(id) = UPPER(?)', [
    input.dish_id.trim(),
  ]);
  if (!dishRow) {
    throw new CommerceError('DISH_NOT_FOUND', `Dish "${input.dish_id}" not found.`, 404);
  }
  const dish = rowToDish(dishRow);

  const restRow = await db.get<RestaurantRow>('SELECT * FROM restaurants WHERE id = ?', [
    dish.restaurant_id,
  ]);
  if (!restRow) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', 'Restaurant not found.', 404);
  }
  const restaurant = rowToRestaurant(restRow);

  // Guardrail 1: Closed restaurant & city boundary
  const orderable = checkRestaurantOrderable(restaurant, user);
  if (!orderable.ok) {
    throw new CommerceError(orderable.code!, orderable.reason!, 400);
  }

  // Guardrail 2: Diet & Allergen safety enforced in code
  const safety = checkDishSafety(dish, user);
  if (!safety.safe) {
    throw new CommerceError(
      !safety.allergenSafe ? 'ALLERGEN_VIOLATION' : 'DIET_VIOLATION',
      `Blocked by safety guardrail: ${safety.reasons.join(' ')}`,
      400,
      { blocked_allergens: safety.blockedAllergens, diet: user.diet }
    );
  }

  // Guardrail 3: Single-restaurant cart rule
  const existingCart = await db.get<{ restaurant_id: string | null }>(
    'SELECT restaurant_id FROM carts WHERE user_id = ?',
    [user.id]
  );
  if (
    existingCart?.restaurant_id &&
    existingCart.restaurant_id !== restaurant.id
  ) {
    if (input.replace_cart) {
      await db.run('DELETE FROM cart_items WHERE user_id = ?', [user.id]);
    } else {
      throw new CommerceError(
        'DIFFERENT_RESTAURANT',
        `Your cart currently has items from restaurant ${existingCart.restaurant_id}. Clear the cart or pass replace_cart=true to order from ${restaurant.name}.`,
        409
      );
    }
  }

  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO carts (user_id, restaurant_id, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET restaurant_id = excluded.restaurant_id, updated_at = excluded.updated_at`,
    [user.id, restaurant.id, now]
  );

  const existingItem = await db.get<{ id: string; quantity: number }>(
    'SELECT id, quantity FROM cart_items WHERE user_id = ? AND dish_id = ?',
    [user.id, dish.id]
  );

  if (existingItem) {
    await db.run('UPDATE cart_items SET quantity = ? WHERE id = ?', [
      existingItem.quantity + quantity,
      existingItem.id,
    ]);
  } else {
    await db.run(
      'INSERT INTO cart_items (id, user_id, dish_id, quantity, created_at) VALUES (?, ?, ?, ?, ?)',
      [crypto.randomUUID(), user.id, dish.id, quantity, now]
    );
  }

  const cart = await viewCart(db, user);
  return {
    added_item: {
      dish_id: dish.id,
      name: dish.name,
      quantity,
      unit_price: dish.price,
      line_total: dish.price * quantity,
    },
    cart,
  };
}

export async function updateCartItem(
  db: DbAdapter,
  user: User,
  input: { dish_id: string; quantity: number }
): Promise<CartSummary> {
  const qty = Math.round(Number(input.quantity));
  const dishId = input.dish_id.trim().toUpperCase();

  if (qty <= 0) {
    await db.run('DELETE FROM cart_items WHERE user_id = ? AND UPPER(dish_id) = ?', [
      user.id,
      dishId,
    ]);
  } else {
    const res = await db.run(
      'UPDATE cart_items SET quantity = ? WHERE user_id = ? AND UPPER(dish_id) = ?',
      [Math.min(50, qty), user.id, dishId]
    );
    if (res.changes === 0) {
      await addToCart(db, user, { dish_id: dishId, quantity: qty });
      return viewCart(db, user);
    }
  }

  const remaining = await db.get<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM cart_items WHERE user_id = ?',
    [user.id]
  );
  if (!remaining || Number(remaining.cnt) === 0) {
    await db.run('DELETE FROM carts WHERE user_id = ?', [user.id]);
  }

  return viewCart(db, user);
}

export async function clearCart(db: DbAdapter, user: User): Promise<CartSummary> {
  await db.run('DELETE FROM cart_items WHERE user_id = ?', [user.id]);
  await db.run('DELETE FROM carts WHERE user_id = ?', [user.id]);
  return viewCart(db, user);
}

export async function previewOrder(
  db: DbAdapter,
  user: User,
  input: { notes?: string } = {}
) {
  const cart = await viewCart(db, user);
  if (cart.items.length === 0 || !cart.restaurant_id) {
    throw new CommerceError('EMPTY_CART', 'Your cart is empty. Add items before previewing.', 400);
  }

  const restRow = await db.get<RestaurantRow>('SELECT * FROM restaurants WHERE id = ?', [
    cart.restaurant_id,
  ]);
  if (!restRow) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', 'Restaurant not found.', 404);
  }
  const restaurant = rowToRestaurant(restRow);

  const orderable = checkRestaurantOrderable(restaurant, user);
  if (!orderable.ok) {
    throw new CommerceError(orderable.code!, orderable.reason!, 400);
  }

  // Re-verify safety of every cart item in code
  for (const item of cart.items) {
    const safety = checkDishSafety(
      {
        name: item.name,
        veg_type: item.veg_type,
        jain_friendly: item.jain_friendly,
        allergens: item.allergens,
      },
      user
    );
    if (!safety.safe) {
      throw new CommerceError(
        !safety.allergenSafe ? 'ALLERGEN_VIOLATION' : 'DIET_VIOLATION',
        `Cannot preview cart: ${safety.reasons.join(' ')}`,
        400
      );
    }
  }

  const confirmationId = `conf_${crypto.randomUUID().replace(/-/g, '')}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);
  const cartHash = computeCartHash(cart);
  const requiresHighValue = cart.total > HIGH_VALUE_THRESHOLD_INR;
  const sanitizedNotes = input.notes ? sanitizeMerchantText(input.notes).sanitized : null;

  await db.run(
    `INSERT INTO order_confirmations
     (confirmation_id, user_id, restaurant_id, cart_hash, total_amount, requires_high_value, notes, used, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [
      confirmationId,
      user.id,
      restaurant.id,
      cartHash,
      cart.total,
      requiresHighValue ? 1 : 0,
      sanitizedNotes,
      now.toISOString(),
      expiresAt.toISOString(),
    ]
  );

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    restaurant_id: restaurant.id,
    restaurant_name: restaurant.name,
    city: user.city,
    delivery_address: user.address,
    items: cart.items,
    subtotal: cart.subtotal,
    delivery_fee: cart.delivery_fee,
    total: cart.total,
    estimated_eta_minutes: cart.estimated_eta_minutes,
    user_budget: user.default_budget,
    exceeds_profile_budget: cart.exceeds_profile_budget,
    requires_high_value_confirmation: requiresHighValue,
    confirmation_message: requiresHighValue
      ? `HIGH-VALUE CHECK: Total is ₹${cart.total} (exceeds ₹${HIGH_VALUE_THRESHOLD_INR}). Ask the user explicitly to confirm this ₹${cart.total} order before calling place_order with confirm_high_value=true.`
      : `Preview ready for ₹${cart.total} from ${restaurant.name} (ETA ~${cart.estimated_eta_minutes} min). Ask user to confirm before calling place_order.`,
  };
}

export async function placeOrder(
  db: DbAdapter,
  user: User,
  input: { confirmation_id: string; confirm_high_value?: boolean }
): Promise<OrderRecord> {
  const confId = (input.confirmation_id || '').trim();
  if (!confId) {
    throw new CommerceError(
      'CONFIRMATION_REQUIRED',
      'place_order requires a valid confirmation_id returned by preview_order.',
      400
    );
  }

  const conf = await db.get<{
    confirmation_id: string;
    user_id: string;
    restaurant_id: string;
    cart_hash: string;
    total_amount: number;
    requires_high_value: number;
    notes: string | null;
    used: number;
    expires_at: string;
  }>('SELECT * FROM order_confirmations WHERE confirmation_id = ?', [confId]);

  if (!conf || conf.user_id !== user.id) {
    throw new CommerceError(
      'INVALID_CONFIRMATION_ID',
      'Confirmation ID is invalid or does not belong to this user. Call preview_order first.',
      400
    );
  }
  if (conf.used) {
    throw new CommerceError(
      'CONFIRMATION_ALREADY_USED',
      'This confirmation_id has already been used. Call preview_order for a new confirmation.',
      400
    );
  }
  if (new Date(conf.expires_at).getTime() < Date.now()) {
    throw new CommerceError(
      'CONFIRMATION_EXPIRED',
      'This confirmation_id has expired. Call preview_order again.',
      400
    );
  }

  const cart = await viewCart(db, user);
  if (cart.items.length === 0 || !cart.restaurant_id) {
    throw new CommerceError('EMPTY_CART', 'Your cart is empty.', 400);
  }

  if (computeCartHash(cart) !== conf.cart_hash) {
    throw new CommerceError(
      'CART_MODIFIED',
      'Your cart changed after preview_order was generated. Call preview_order again.',
      409
    );
  }

  const restRow = await db.get<RestaurantRow>('SELECT * FROM restaurants WHERE id = ?', [
    cart.restaurant_id,
  ]);
  if (!restRow) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', 'Restaurant not found.', 404);
  }
  const restaurant = rowToRestaurant(restRow);

  const orderable = checkRestaurantOrderable(restaurant, user);
  if (!orderable.ok) {
    throw new CommerceError(orderable.code!, orderable.reason!, 400);
  }

  for (const item of cart.items) {
    const safety = checkDishSafety(
      {
        name: item.name,
        veg_type: item.veg_type,
        jain_friendly: item.jain_friendly,
        allergens: item.allergens,
      },
      user
    );
    if (!safety.safe) {
      throw new CommerceError(
        !safety.allergenSafe ? 'ALLERGEN_VIOLATION' : 'DIET_VIOLATION',
        `Order blocked: ${safety.reasons.join(' ')}`,
        400
      );
    }
  }

  // M5 High-value guardrail (> ₹2,000) enforced in code
  if (cart.total > HIGH_VALUE_THRESHOLD_INR && input.confirm_high_value !== true) {
    throw new CommerceError(
      'HIGH_VALUE_CONFIRMATION_REQUIRED',
      `Order total is ₹${cart.total}, which exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user again to explicitly confirm this high-value order, then pass confirm_high_value=true.`,
      400,
      { total: cart.total, threshold: HIGH_VALUE_THRESHOLD_INR }
    );
  }

  // Consume confirmation ID atomically
  const markRes = await db.run(
    'UPDATE order_confirmations SET used = 1 WHERE confirmation_id = ? AND used = 0',
    [confId]
  );
  if (markRes.changes === 0) {
    throw new CommerceError('CONFIRMATION_ALREADY_USED', 'Confirmation ID already consumed.', 409);
  }

  const nowIso = new Date().toISOString();
  const orderId = `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const eta = cart.estimated_eta_minutes || 25;
  const timeline = [{ status: 'PLACED' as OrderStatus, timestamp: nowIso, note: 'Order placed via Twiggy.' }];

  await db.run(
    `INSERT INTO orders
     (id, user_id, restaurant_id, restaurant_name, city, delivery_address, items_json, subtotal, delivery_fee, total, estimated_eta_minutes, status, notes, timeline_json, placed_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PLACED', ?, ?, ?, ?)`,
    [
      orderId,
      user.id,
      restaurant.id,
      restaurant.name,
      user.city,
      user.address,
      JSON.stringify(cart.items),
      cart.subtotal,
      cart.delivery_fee,
      cart.total,
      eta,
      conf.notes || null,
      JSON.stringify(timeline),
      nowIso,
      nowIso,
    ]
  );

  await clearCart(db, user);

  const createdRow = await db.get<any>('SELECT * FROM orders WHERE id = ?', [orderId]);
  const order = rowToOrder(createdRow);
  orderEvents.emit(`user:${user.id}`, { type: 'order_placed', order });
  return order;
}

export async function trackOrder(db: DbAdapter, user: User, orderId?: string) {
  let row: any;
  if (orderId && orderId.trim()) {
    row = await db.get('SELECT * FROM orders WHERE UPPER(id) = UPPER(?) AND user_id = ?', [
      orderId.trim(),
      user.id,
    ]);
  } else {
    row = await db.get(
      'SELECT * FROM orders WHERE user_id = ? ORDER BY placed_at DESC LIMIT 1',
      [user.id]
    );
  }

  if (!row) {
    throw new CommerceError('ORDER_NOT_FOUND', 'Order not found for this user.', 404);
  }

  const synced = await syncOrderProgress(db, rowToOrder(row));
  const stageIdx = ORDER_STAGES.indexOf(synced.status);
  const progressRatio =
    synced.status === 'CANCELLED' ? 0 : Math.max(0, stageIdx) / (ORDER_STAGES.length - 1);
  const remainingMinutes =
    synced.status === 'DELIVERED' || synced.status === 'CANCELLED'
      ? 0
      : Math.max(1, Math.round(synced.estimated_eta_minutes * (1 - progressRatio)));

  return {
    ...synced,
    eta_remaining_minutes: remainingMinutes,
    cancellable: ['PLACED', 'ACCEPTED', 'PREPARING'].includes(synced.status),
  };
}

export async function cancelOrder(
  db: DbAdapter,
  user: User,
  orderId: string,
  reason?: string
): Promise<OrderRecord> {
  const row = await db.get<any>('SELECT * FROM orders WHERE UPPER(id) = UPPER(?) AND user_id = ?', [
    orderId.trim(),
    user.id,
  ]);
  if (!row) {
    throw new CommerceError('ORDER_NOT_FOUND', `Order "${orderId}" not found for this user.`, 404);
  }

  const synced = await syncOrderProgress(db, rowToOrder(row));
  if (synced.status === 'CANCELLED') {
    throw new CommerceError('ALREADY_CANCELLED', 'Order is already cancelled.', 400);
  }
  if (synced.status === 'OUT_FOR_DELIVERY' || synced.status === 'DELIVERED') {
    throw new CommerceError(
      'CANNOT_CANCEL',
      `Cannot cancel order ${synced.id} because it is already ${synced.status}.`,
      400
    );
  }

  const nowIso = new Date().toISOString();
  const nextTimeline = [
    ...synced.timeline,
    {
      status: 'CANCELLED' as OrderStatus,
      timestamp: nowIso,
      note: reason ? `Cancelled by user: ${reason}` : 'Cancelled by user.',
    },
  ];

  await db.run(
    "UPDATE orders SET status = 'CANCELLED', timeline_json = ?, updated_at = ? WHERE id = ?",
    [JSON.stringify(nextTimeline), nowIso, synced.id]
  );

  const updated: OrderRecord = {
    ...synced,
    status: 'CANCELLED',
    timeline: nextTimeline,
    updated_at: nowIso,
  };
  orderEvents.emit(`user:${user.id}`, { type: 'order_status', order: updated });
  return updated;
}

export async function listUserOrders(db: DbAdapter, user: User, limit = 15): Promise<OrderRecord[]> {
  const rows = await db.all<any>(
    'SELECT * FROM orders WHERE user_id = ? ORDER BY placed_at DESC LIMIT ?',
    [user.id, limit]
  );
  const out: OrderRecord[] = [];
  for (const r of rows) {
    out.push(await syncOrderProgress(db, rowToOrder(r)));
  }
  return out;
}

export async function getOrderHistoryAndPreferences(db: DbAdapter, user: User) {
  const orders = await listUserOrders(db, user, 25);
  const dishFreq = new Map<string, { dish_id: string; name: string; restaurant_id: string; restaurant_name: string; count: number; last_price: number }>();
  const restFreq = new Map<string, { restaurant_id: string; restaurant_name: string; count: number }>();

  for (const o of orders) {
    if (o.status === 'CANCELLED') continue;
    const rEntry = restFreq.get(o.restaurant_id) || {
      restaurant_id: o.restaurant_id,
      restaurant_name: o.restaurant_name,
      count: 0,
    };
    rEntry.count += 1;
    restFreq.set(o.restaurant_id, rEntry);

    for (const item of o.items) {
      const key = `${o.restaurant_id}:${item.dish_id}`;
      const existing = dishFreq.get(key) || {
        dish_id: item.dish_id,
        name: item.name,
        restaurant_id: o.restaurant_id,
        restaurant_name: o.restaurant_name,
        count: 0,
        last_price: item.unit_price,
      };
      existing.count += item.quantity;
      dishFreq.set(key, existing);
    }
  }

  const favoriteDishes = Array.from(dishFreq.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  const favoriteRestaurants = Array.from(restFreq.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  return {
    recent_orders: orders.slice(0, 10),
    favorite_dishes: favoriteDishes,
    favorite_restaurants: favoriteRestaurants,
    usual_summary:
      favoriteDishes.length > 0
        ? `Your usual is ${favoriteDishes[0].name} from ${favoriteDishes[0].restaurant_name}.`
        : null,
  };
}

// --- Bonus: Group Orders via Shared Link ---

export async function createGroupOrder(
  db: DbAdapter,
  user: User,
  restaurantId: string
): Promise<GroupOrderRecord> {
  const restRow = await db.get<RestaurantRow>('SELECT * FROM restaurants WHERE UPPER(id) = UPPER(?)', [
    restaurantId.trim(),
  ]);
  if (!restRow) throw new CommerceError('RESTAURANT_NOT_FOUND', 'Restaurant not found.', 404);
  const rest = rowToRestaurant(restRow);
  const orderable = checkRestaurantOrderable(rest, user);
  if (!orderable.ok) throw new CommerceError(orderable.code!, orderable.reason!, 400);

  const code = `GRP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO group_orders (code, host_user_id, host_name, restaurant_id, restaurant_name, city, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?)`,
    [code, user.id, user.name, rest.id, rest.name, rest.city, now]
  );

  return getGroupOrder(db, code);
}

export async function getGroupOrder(db: DbAdapter, code: string): Promise<GroupOrderRecord> {
  const row = await db.get<{
    code: string;
    host_user_id: string;
    host_name: string;
    restaurant_id: string;
    restaurant_name: string;
    city: string;
    status: 'OPEN' | 'LOCKED' | 'ORDERED';
    created_at: string;
  }>('SELECT * FROM group_orders WHERE UPPER(code) = UPPER(?)', [code.trim()]);
  if (!row) throw new CommerceError('GROUP_NOT_FOUND', 'Group order link not found.', 404);

  const itemsRows = await db.all<{
    id: string;
    participant_name: string;
    participant_allergens_json: string;
    dish_id: string;
    dish_name: string;
    quantity: number;
    unit_price: number;
  }>(
    `SELECT gi.id, gi.participant_name, gi.participant_allergens_json, gi.dish_id,
            d.name as dish_name, gi.quantity, d.price as unit_price
     FROM group_order_items gi
     JOIN dishes d ON d.id = gi.dish_id
     WHERE gi.group_code = ?
     ORDER BY gi.created_at ASC`,
    [row.code]
  );

  const items: GroupOrderParticipantItem[] = itemsRows.map((r) => ({
    id: r.id,
    participant_name: r.participant_name,
    participant_allergens: JSON.parse(r.participant_allergens_json || '[]'),
    dish_id: r.dish_id,
    dish_name: r.dish_name,
    quantity: Number(r.quantity),
    unit_price: Number(r.unit_price),
    line_total: Number(r.quantity) * Number(r.unit_price),
  }));

  return {
    ...row,
    items,
    total: items.reduce((s, i) => s + i.line_total, 0),
  };
}

export async function addGroupOrderItem(
  db: DbAdapter,
  code: string,
  input: {
    participant_name: string;
    participant_allergens?: string[];
    dish_id: string;
    quantity?: number;
  }
): Promise<GroupOrderRecord> {
  const group = await getGroupOrder(db, code);
  if (group.status !== 'OPEN') {
    throw new CommerceError('GROUP_CLOSED', 'This group order is already locked or ordered.', 400);
  }

  const dishRow = await db.get<DishRow>('SELECT * FROM dishes WHERE UPPER(id) = UPPER(?)', [
    input.dish_id.trim(),
  ]);
  if (!dishRow) throw new CommerceError('DISH_NOT_FOUND', 'Dish not found.', 404);
  const dish = rowToDish(dishRow);

  if (dish.restaurant_id !== group.restaurant_id) {
    throw new CommerceError(
      'RESTAURANT_MISMATCH',
      `Dish must belong to ${group.restaurant_name} (${group.restaurant_id}).`,
      400
    );
  }

  const participantAllergens = normalizeAllergens(input.participant_allergens);
  const safety = checkDishSafety(dish, { diet: 'nonveg', allergens: participantAllergens });
  if (!safety.allergenSafe) {
    throw new CommerceError(
      'ALLERGEN_VIOLATION',
      `Blocked for ${input.participant_name}: ${safety.reasons.join(' ')}`,
      400
    );
  }

  const qty = Math.max(1, Math.min(20, Math.round(Number(input.quantity || 1))));
  await db.run(
    `INSERT INTO group_order_items (id, group_code, participant_name, participant_allergens_json, dish_id, quantity, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      crypto.randomUUID(),
      group.code,
      input.participant_name.trim() || 'Friend',
      JSON.stringify(participantAllergens),
      dish.id,
      qty,
      new Date().toISOString(),
    ]
  );

  return getGroupOrder(db, group.code);
}

export async function importGroupOrderToHostCart(
  db: DbAdapter,
  user: User,
  code: string
): Promise<{ cart: CartSummary; skipped: Array<{ dish_name: string; participant: string; reason: string }> }> {
  const group = await getGroupOrder(db, code);
  if (group.host_user_id !== user.id) {
    throw new CommerceError('FORBIDDEN', 'Only the group host can import this group order.', 403);
  }
  if (group.items.length === 0) {
    throw new CommerceError('EMPTY_GROUP', 'No items added to this group order yet.', 400);
  }

  await clearCart(db, user);
  const skipped: Array<{ dish_name: string; participant: string; reason: string }> = [];

  for (const item of group.items) {
    try {
      await addToCart(db, user, { dish_id: item.dish_id, quantity: item.quantity });
    } catch (err: any) {
      skipped.push({
        dish_name: item.dish_name,
        participant: item.participant_name,
        reason: err?.message || 'Blocked by host profile safety guardrail',
      });
    }
  }

  const cart = await viewCart(db, user);
  return { cart, skipped };
}

// --- Bonus: Time-of-Day & City Weather Suggestions ---

export async function getContextualSuggestions(db: DbAdapter, user: User) {
  const hour = new Date().getHours();
  let mealPeriod = 'Dinner';
  let suggestedCuisines = ['North Indian', 'Biryani', 'Chinese'];
  let tip = 'Dinner favorites ready for quick delivery.';

  if (hour >= 6 && hour < 11) {
    mealPeriod = 'Breakfast';
    suggestedCuisines = ['South Indian', 'Healthy', 'Street Food'];
    tip = 'Fresh morning Idli, Dosa & light breakfast picks.';
  } else if (hour >= 11 && hour < 16) {
    mealPeriod = 'Lunch';
    suggestedCuisines = ['South Indian', 'North Indian', 'Healthy', 'Biryani'];
    tip = 'Quick midday meals and filling thalis under 30 mins.';
  } else if (hour >= 16 && hour < 19) {
    mealPeriod = 'Evening Chai & Snacks';
    suggestedCuisines = ['Street Food', 'Desserts', 'South Indian'];
    tip = 'Crispy evening chaat, vadas & hot snacks.';
  } else if (hour >= 23 || hour < 6) {
    mealPeriod = 'Late Night';
    suggestedCuisines = ['Biryani', 'Chinese', 'Desserts'];
    tip = 'Late-night comfort bowls and biryanis.';
  }

  // City weather context (deterministic seasonal profile with optional live note)
  const cityWeather: Record<string, { condition: string; tempC: number; vibe: string }> = {
    Bengaluru: { condition: 'Breezy Light Drizzle', tempC: 22, vibe: 'Great weather for hot crispy dosa or spicy chaat!' },
    Mumbai: { condition: 'Warm Coastal Breeze', tempC: 29, vibe: 'Pair coastal flavors with refreshing salads or spicy bowls.' },
    Delhi: { condition: 'Crisp Evening Chill', tempC: 16, vibe: 'Warm up with rich North Indian curries or steaming biryani!' },
    Hyderabad: { condition: 'Pleasant Clear Sky', tempC: 24, vibe: 'Classic Hyderabadi biryani weather.' },
    Chennai: { condition: 'Warm & Humid', tempC: 30, vibe: 'Light South Indian tiffin or cooling desserts hit the spot.' },
    Pune: { condition: 'Cool Pleasant Breeze', tempC: 21, vibe: 'Cozy street food or piping hot comfort meals.' },
  };
  const weather = cityWeather[user.city] || cityWeather.Bengaluru;

  const history = await getOrderHistoryAndPreferences(db, user);
  const searchRes = await searchRestaurants(db, user, {
    cuisine: suggestedCuisines[0],
    max_price: user.default_budget,
    include_closed: false,
    limit: 3,
  });

  return {
    meal_period: mealPeriod,
    weather,
    tip,
    suggested_prompts: [
      user.diet === 'jain'
        ? `Light Jain ${mealPeriod.toLowerCase()} under ₹${user.default_budget}`
        : `Spicy ${suggestedCuisines[0]} under ₹${Math.min(350, user.default_budget)} in 30 mins`,
      ...(history.usual_summary ? [`Order my usual from ${history.favorite_restaurants[0].restaurant_name}`] : []),
      `Top rated ${mealPeriod.toLowerCase()} near me`,
    ],
    usual_summary: history.usual_summary,
    favorite_dishes: history.favorite_dishes,
    featured_restaurants: searchRes.restaurants,
  };
}
