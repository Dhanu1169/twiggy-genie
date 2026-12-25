export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  default_budget: number;
  is_eval: boolean;
}

export interface DishSummary {
  id: string;
  restaurant_id?: string;
  name: string;
  price: number;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
  delivery_eta_minutes: number;
  rating: number;
  safe_for_user?: boolean;
  blocked_reasons?: string[];
}

export interface RestaurantItem {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  can_order: boolean;
  price_band: number;
  distance_km: number;
  travel_minutes: number;
  estimated_min_eta_minutes: number;
  matching_safe_dishes_count: number;
  sample_matching_dishes: DishSummary[];
}

export interface CartItem {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
  rating: number;
}

export interface CartSummary {
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  city: string;
  delivery_address: string;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  total: number;
  estimated_eta_minutes: number | null;
  user_budget: number;
  exceeds_profile_budget: boolean;
  requires_high_value_confirmation: boolean;
}

export interface OrderRecord {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  city: string;
  delivery_address: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  total: number;
  estimated_eta_minutes: number;
  eta_remaining_minutes?: number;
  cancellable?: boolean;
  status: OrderStatus;
  placed_at: string;
  updated_at: string;
  timeline: Array<{ status: OrderStatus; timestamp: string; note: string }>;
}

export interface ToolTrace {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  isError: boolean;
  durationMs: number;
  summary: string;
  rawResult: unknown;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system_event';
  content: string;
  traces?: ToolTrace[];
  orderSnapshot?: OrderRecord;
  streaming?: boolean;
}

export interface ContextData {
  meal_period: string;
  weather: { condition: string; tempC: number; vibe: string };
  tip: string;
  suggested_prompts: string[];
  usual_summary: string | null;
  favorite_dishes: Array<{
    dish_id: string;
    name: string;
    restaurant_id: string;
    restaurant_name: string;
    count: number;
    last_price: number;
  }>;
}

export interface GroupOrderData {
  group: {
    code: string;
    host_name: string;
    restaurant_id: string;
    restaurant_name: string;
    city: string;
    status: string;
    total: number;
    items: Array<{
      id: string;
      participant_name: string;
      participant_allergens: string[];
      dish_id: string;
      dish_name: string;
      quantity: number;
      unit_price: number;
      line_total: number;
    }>;
  };
  restaurant: RestaurantItem;
  menu: DishSummary[];
}
