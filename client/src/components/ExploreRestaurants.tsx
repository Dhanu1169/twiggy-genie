import {
  Clock,
  Flame,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  Users,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { DishSummary, RestaurantItem, UserProfile } from '../types';

const CUISINES = [
  'All',
  'South Indian',
  'North Indian',
  'Biryani',
  'Chinese',
  'Street Food',
  'Seafood',
  'Healthy',
  'Desserts',
];

const CUISINE_GRADIENTS: Record<string, string> = {
  'South Indian': 'from-emerald-500/25 to-amber-500/20 border-emerald-500/30 text-emerald-300',
  'North Indian': 'from-orange-500/25 to-rose-500/20 border-orange-500/30 text-orange-300',
  Biryani: 'from-amber-500/30 to-orange-600/20 border-amber-500/35 text-amber-200',
  Chinese: 'from-rose-500/25 to-amber-500/20 border-rose-500/30 text-rose-300',
  'Street Food': 'from-orange-500/25 to-yellow-500/20 border-orange-500/30 text-amber-300',
  Seafood: 'from-cyan-500/25 to-blue-500/20 border-cyan-500/30 text-cyan-300',
  Healthy: 'from-teal-500/25 to-emerald-500/20 border-teal-500/30 text-teal-300',
  Desserts: 'from-pink-500/25 to-purple-500/20 border-pink-500/30 text-pink-300',
};

function getInitials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');
}

interface Props {
  user: UserProfile | null;
  onCartChanged: () => Promise<void>;
  onGroupCreated: (code: string) => void;
}

const VegMarker: React.FC<{ vegType: 'veg' | 'egg' | 'nonveg' }> = ({ vegType }) => {
  const border =
    vegType === 'veg'
      ? 'border-emerald-400'
      : vegType === 'egg'
        ? 'border-amber-400'
        : 'border-rose-400';
  const dot =
    vegType === 'veg'
      ? 'bg-emerald-400'
      : vegType === 'egg'
        ? 'bg-amber-400'
        : 'bg-rose-400';
  return (
    <span
      className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border ${border}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
    </span>
  );
};

export const ExploreRestaurants: React.FC<Props> = ({ user, onCartChanged, onGroupCreated }) => {
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState('All');
  const [maxPrice, setMaxPrice] = useState<string>('');
  const [maxEta, setMaxEta] = useState<string>('');
  const [safeOnly, setSafeOnly] = useState(false);
  const [restaurants, setRestaurants] = useState<RestaurantItem[]>([]);
  const [selectedRest, setSelectedRest] = useState<RestaurantItem | null>(null);
  const [dishes, setDishes] = useState<DishSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [menuLoading, setMenuLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const loadRestaurants = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.restaurants({
        city: user?.city || 'Bengaluru',
        query: query.trim() || undefined,
        cuisine: cuisine === 'All' ? undefined : cuisine,
        max_price: maxPrice ? Number(maxPrice) : undefined,
        max_eta: maxEta ? Number(maxEta) : undefined,
        limit: 30,
      });
      setRestaurants(res.restaurants);
    } finally {
      setLoading(false);
    }
  }, [user?.city, query, cuisine, maxPrice, maxEta]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadRestaurants();
    }, 240);
    return () => clearTimeout(t);
  }, [loadRestaurants, user?.diet, user?.allergens.join(',')]);

  const openMenu = async (r: RestaurantItem, filterSafe = safeOnly) => {
    setSelectedRest(r);
    setMenuLoading(true);
    setFeedback(null);
    try {
      const res = await api.menu(r.id, filterSafe);
      setDishes(res.dishes);
    } finally {
      setMenuLoading(false);
    }
  };

  useEffect(() => {
    if (selectedRest) {
      openMenu(selectedRest, safeOnly);
    }
  }, [safeOnly, user?.diet, user?.allergens.join(',')]);

  const handleAdd = async (dish: DishSummary) => {
    setFeedback(null);
    try {
      await api.addToCart(dish.id, 1, false);
      await onCartChanged();
      setFeedback({ ok: true, text: `Added ${dish.name} (₹${dish.price}) to your cart.` });
    } catch (err: any) {
      if (err.message.includes('replace_cart')) {
        await api.addToCart(dish.id, 1, true);
        await onCartChanged();
        setFeedback({ ok: true, text: `Switched restaurant & added ${dish.name}.` });
      } else {
        setFeedback({ ok: false, text: err.message });
      }
    }
  };

  const handleStartGroup = async (r: RestaurantItem) => {
    try {
      const res = await api.createGroupOrder(r.id);
      onGroupCreated(res.code);
    } catch (err: any) {
      setFeedback({ ok: false, text: err.message });
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden p-4 sm:p-5">
      {/* Search & Filter Command Bar */}
      <div className="mb-3.5 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[210px] flex-1">
          <Search className="absolute top-2.5 left-3.5 h-4 w-4 text-zinc-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadRestaurants()}
            placeholder={`Search restaurants or dishes in ${user?.city || 'Bengaluru'}...`}
            className="w-full rounded-xl border border-white/[0.08] bg-white/[0.04] py-2 pr-3 pl-10 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-orange-500/60 focus:outline-none"
          />
        </div>
        <input
          type="number"
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
          placeholder="Max ₹"
          className="w-24 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-orange-500/60 focus:outline-none"
        />
        <input
          type="number"
          value={maxEta}
          onChange={(e) => setMaxEta(e.target.value)}
          placeholder="Max ETA"
          className="w-24 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-orange-500/60 focus:outline-none"
        />
        <button
          onClick={() => setSafeOnly((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
            safeOnly
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
              : 'border-white/[0.08] bg-white/[0.04] text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
          Safe Menu Only
        </button>
        <button
          onClick={loadRestaurants}
          className="rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 shadow-md transition hover:brightness-110"
        >
          Filter
        </button>
      </div>

      {/* Cuisine Pills */}
      <div className="no-scrollbar mb-4 flex shrink-0 gap-1.5 overflow-x-auto pb-1">
        {CUISINES.map((c) => (
          <button
            key={c}
            onClick={() => setCuisine(c)}
            className={`shrink-0 rounded-full px-3.5 py-1 text-xs font-semibold transition ${
              cuisine === c
                ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-zinc-950 shadow-[0_2px_12px_rgba(249,115,22,0.3)]'
                : 'border border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:border-white/20 hover:text-zinc-100'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      {/* Split Pane: Restaurant Directory + Menu Inspector */}
      <div className="grid flex-1 min-h-0 grid-cols-1 gap-4 overflow-hidden lg:grid-cols-2">
        <div className="min-h-0 space-y-2.5 overflow-y-auto pr-1">
          {loading ? (
            <div className="space-y-2.5">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="shimmer-skeleton h-24 rounded-2xl border border-white/[0.06]"
                />
              ))}
            </div>
          ) : restaurants.length === 0 ? (
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-8 text-center text-sm text-zinc-400">
              No matching safe restaurants found in {user?.city || 'your city'}.
            </div>
          ) : (
            restaurants.map((r) => {
              const badgeGrad =
                CUISINE_GRADIENTS[r.cuisine] ||
                'from-orange-500/20 to-amber-500/15 border-orange-500/30 text-orange-300';
              return (
                <div
                  key={r.id}
                  onClick={() => openMenu(r)}
                  className={`hover-lift cursor-pointer rounded-2xl border p-3.5 ${
                    selectedRest?.id === r.id
                      ? 'border-orange-500/70 bg-white/[0.06] shadow-[0_0_24px_rgba(249,115,22,0.14)]'
                      : 'border-white/[0.07] bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border bg-gradient-to-br text-xs font-extrabold tracking-tight ${badgeGrad}`}
                      >
                        {getInitials(r.name)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-white">{r.name}</span>
                          <span className="rounded-md border border-white/10 bg-black/40 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                            {r.id}
                          </span>
                          {!r.is_open && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                              <Lock className="h-2.5 w-2.5" /> CLOSED
                            </span>
                          )}
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs text-zinc-400">
                          <span className="font-semibold text-orange-300">{r.cuisine}</span> ·{' '}
                          {r.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 font-mono text-xs font-bold text-emerald-300">
                      <Star className="h-3 w-3 fill-current" />
                      {r.rating}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-[11px] text-zinc-400">
                    <div className="flex items-center gap-3">
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3 text-orange-400" />
                        {r.estimated_min_eta_minutes}+ mins ({r.distance_km} km)
                      </span>
                      <span className="font-medium text-emerald-400">
                        {r.matching_safe_dishes_count} safe dishes
                      </span>
                    </div>
                    {r.is_open && user && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleStartGroup(r);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:border-orange-500/50 hover:text-orange-200"
                      >
                        <Users className="h-3 w-3 text-orange-400" />
                        Group Order
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="glass-surface flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/[0.08]">
          {!selectedRest ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <ShieldCheck className="mb-2.5 h-8 w-8 text-zinc-600" />
              <p className="text-sm font-medium text-zinc-300">Menu & Guardrail Inspector</p>
              <p className="mt-1 max-w-xs text-xs text-zinc-500">
                Select any restaurant to view live ETAs, allergens, and code-enforced diet filters.
              </p>
            </div>
          ) : (
            <>
              <div className="border-b border-white/[0.08] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-white">{selectedRest.name}</h3>
                    <p className="text-xs text-zinc-400">
                      {selectedRest.cuisine} · {selectedRest.open_hours}
                    </p>
                  </div>
                  {!selectedRest.is_open && (
                    <span className="rounded-lg bg-rose-500/20 px-2.5 py-1 text-xs font-semibold text-rose-300">
                      Closed — Orders Blocked
                    </span>
                  )}
                </div>
                {feedback && (
                  <div
                    className={`animate-fade-up mt-3 rounded-xl border px-3 py-2 text-xs ${
                      feedback.ok
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                        : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                    }`}
                  >
                    {feedback.text}
                  </div>
                )}
              </div>

              <div className="flex-1 min-h-0 space-y-2 overflow-y-auto p-4">
                {menuLoading ? (
                  <div className="p-6 text-center text-xs text-zinc-500">Loading menu...</div>
                ) : dishes.length === 0 ? (
                  <div className="p-6 text-center text-xs text-zinc-500">
                    No dishes match your active filter.
                  </div>
                ) : (
                  dishes.map((d) => {
                    const blocked = !d.safe_for_user || !selectedRest.is_open;
                    return (
                      <div
                        key={d.id}
                        className={`flex items-center justify-between rounded-xl border p-3 transition ${
                          blocked
                            ? 'border-white/[0.05] bg-black/30 opacity-65'
                            : 'border-white/[0.08] bg-white/[0.03] hover:border-white/15'
                        }`}
                      >
                        <div className="min-w-0 flex-1 pr-3">
                          <div className="flex items-center gap-2">
                            <VegMarker vegType={d.veg_type} />
                            <span className="text-sm font-semibold text-zinc-100">{d.name}</span>
                            {d.jain_friendly && (
                              <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                                Jain
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2.5 text-[11px] text-zinc-400">
                            <span className="font-mono font-bold text-zinc-200">₹{d.price}</span>
                            <span>ETA {d.delivery_eta_minutes}m</span>
                            <span className="flex items-center gap-0.5 text-orange-400">
                              <Flame className="h-3 w-3" /> Spice {d.spice_level}/5
                            </span>
                            {d.allergens.length > 0 && (
                              <span className="text-amber-300">
                                Allergens: {d.allergens.join(', ')}
                              </span>
                            )}
                          </div>
                          {d.blocked_reasons && d.blocked_reasons.length > 0 && (
                            <div className="mt-1.5 flex items-center gap-1 text-[11px] text-rose-300">
                              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                              {d.blocked_reasons[0]}
                            </div>
                          )}
                        </div>

                        <button
                          onClick={() => handleAdd(d)}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                            blocked
                              ? 'border border-rose-500/30 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20'
                              : 'bg-gradient-to-r from-orange-500 to-amber-500 text-zinc-950 hover:brightness-110'
                          }`}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
