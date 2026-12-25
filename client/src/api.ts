import { CartSummary, ContextData, GroupOrderData, OrderRecord, RestaurantItem, UserProfile } from './types';

export const TOKEN_KEY = 'twiggy_genie_token';
export const LLM_KEY = 'twiggy_genie_llm_override';

export interface LlmOverride {
  provider: string;
  apiKey: string;
  model: string;
}

export function getSavedToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function saveToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getLlmOverride(): LlmOverride | null {
  const raw = localStorage.getItem(LLM_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveLlmOverride(cfg: LlmOverride | null) {
  if (cfg && cfg.apiKey.trim()) localStorage.setItem(LLM_KEY, JSON.stringify(cfg));
  else localStorage.removeItem(LLM_KEY);
}

async function apiFetch<T>(url: string, opts: RequestInit = {}): Promise<T> {
  const token = getSavedToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((opts.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  health: () =>
    apiFetch<{ ok: boolean; restaurants: number; dishes: number; llmConfigured: boolean; llmProvider: string | null; llmModel: string | null }>('/api/health'),

  me: () => apiFetch<{ user: UserProfile }>('/api/auth/me'),

  login: (email: string, password: string) =>
    apiFetch<{ user: UserProfile; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (payload: {
    name: string;
    email: string;
    password: string;
    city: string;
    address: string;
    diet: string;
    allergens: string[];
    default_budget: number;
  }) =>
    apiFetch<{ user: UserProfile; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createEvalToken: (payload: {
    diet: string;
    allergens: string[];
    city: string;
    budget: number;
    name?: string;
  }) =>
    apiFetch<{ token: string; user: UserProfile }>('/api/eval/token', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateProfile: (payload: Partial<UserProfile>) =>
    apiFetch<{ user: UserProfile }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  logout: () => apiFetch('/api/auth/logout', { method: 'POST' }),

  restaurants: (params: Record<string, string | number | boolean | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    }
    return apiFetch<{ restaurants: RestaurantItem[] }>(`/api/restaurants?${qs.toString()}`);
  },

  menu: (restaurantId: string, safeOnly = false) =>
    apiFetch<{ restaurant: RestaurantItem; dishes: any[] }>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu?safe_only=${safeOnly}`
    ),

  cart: () => apiFetch<CartSummary>('/api/cart'),

  addToCart: (dish_id: string, quantity = 1, replace_cart = false) =>
    apiFetch<{ cart: CartSummary }>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({ dish_id, quantity, replace_cart }),
    }),

  updateCartItem: (dishId: string, quantity: number) =>
    apiFetch<CartSummary>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }),

  clearCart: () => apiFetch<CartSummary>('/api/cart', { method: 'DELETE' }),

  previewOrder: () =>
    apiFetch<{ confirmation_id: string; total: number; requires_high_value_confirmation: boolean }>(
      '/api/orders/preview',
      { method: 'POST', body: JSON.stringify({}) }
    ),

  placeOrder: (confirmation_id: string, confirm_high_value = false) =>
    apiFetch<OrderRecord>('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ confirmation_id, confirm_high_value }),
    }),

  orders: () => apiFetch<{ orders: OrderRecord[] }>('/api/orders'),

  advanceOrder: (id: string) =>
    apiFetch<OrderRecord>(`/api/orders/${encodeURIComponent(id)}/advance`, { method: 'POST' }),

  cancelOrder: (id: string) =>
    apiFetch<OrderRecord>(`/api/orders/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),

  context: () => apiFetch<ContextData>('/api/context'),

  createGroupOrder: (restaurant_id: string) =>
    apiFetch<{ code: string }>('/api/group-orders', {
      method: 'POST',
      body: JSON.stringify({ restaurant_id }),
    }),

  getGroupOrder: (code: string) =>
    apiFetch<GroupOrderData>(`/api/group-orders/${encodeURIComponent(code)}`),

  addGroupItem: (
    code: string,
    payload: { participant_name: string; participant_allergens: string[]; dish_id: string; quantity: number }
  ) =>
    apiFetch(`/api/group-orders/${encodeURIComponent(code)}/items`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  importGroupOrder: (code: string) =>
    apiFetch<{ cart: CartSummary; skipped: Array<{ dish_name: string; participant: string; reason: string }> }>(
      `/api/group-orders/${encodeURIComponent(code)}/import`,
      { method: 'POST' }
    ),
};
