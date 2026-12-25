import {
  AlertTriangle,
  Bike,
  CheckCircle2,
  ChefHat,
  Clock,
  Compass,
  FastForward,
  Flame,
  Minus,
  Package,
  PackageCheck,
  Plus,
  Receipt,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  XCircle,
} from 'lucide-react';
import React, { useState } from 'react';
import { api } from '../api';
import { CartSummary, OrderRecord, OrderStatus } from '../types';

const STAGES: OrderStatus[] = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

const STAGE_META: Record<
  Exclude<OrderStatus, 'CANCELLED'>,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  PLACED: { label: 'Placed', icon: Receipt },
  ACCEPTED: { label: 'Accepted', icon: CheckCircle2 },
  PREPARING: { label: 'Cooking', icon: ChefHat },
  OUT_FOR_DELIVERY: { label: 'On Way', icon: Bike },
  DELIVERED: { label: 'Delivered', icon: PackageCheck },
};

interface Props {
  cart: CartSummary | null;
  orders: OrderRecord[];
  onRefresh: () => Promise<void>;
  onNavigateExplore?: () => void;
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

export const CartAndTrackerPanel: React.FC<Props> = ({
  cart,
  orders,
  onRefresh,
  onNavigateExplore,
}) => {
  const [busy, setBusy] = useState(false);
  const [confirmPrompt, setConfirmPrompt] = useState<{
    confirmation_id: string;
    total: number;
    requires_high_value_confirmation: boolean;
  } | null>(null);
  const [highValueAck, setHighValueAck] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleQty = async (dishId: string, qty: number) => {
    setBusy(true);
    setError(null);
    setConfirmPrompt(null);
    try {
      await api.updateCartItem(dishId, qty);
      await onRefresh();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setBusy(true);
    setError(null);
    setConfirmPrompt(null);
    try {
      await api.clearCart();
      await onRefresh();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    setBusy(true);
    setError(null);
    setHighValueAck(false);
    try {
      const prev = await api.previewOrder();
      setConfirmPrompt(prev);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPlace = async () => {
    if (!confirmPrompt) return;
    if (confirmPrompt.requires_high_value_confirmation && !highValueAck) {
      setHighValueAck(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.placeOrder(confirmPrompt.confirmation_id, confirmPrompt.requires_high_value_confirmation);
      setConfirmPrompt(null);
      setHighValueAck(false);
      await onRefresh();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleAdvance = async (id: string) => {
    setBusy(true);
    try {
      await api.advanceOrder(id);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.cancelOrder(id);
      await onRefresh();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const budgetPct =
    cart && cart.user_budget > 0 ? Math.min(100, Math.round((cart.total / cart.user_budget) * 100)) : 0;

  return (
    <div className="h-full min-h-0 space-y-4 overflow-y-auto p-4">
      {/* Live Cart Card */}
      <div className="glass-surface rounded-2xl border border-white/[0.08] p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-orange-500/15 text-orange-400">
              <ShoppingBag className="h-4 w-4" />
            </div>
            <h3 className="text-sm font-bold text-white">Live Cart</h3>
            {cart && cart.item_count > 0 && (
              <span className="rounded-full border border-orange-500/30 bg-orange-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-orange-300">
                {cart.item_count} item{cart.item_count > 1 ? 's' : ''}
              </span>
            )}
          </div>
          {cart && cart.items.length > 0 && (
            <button
              onClick={handleClear}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-zinc-400 transition hover:bg-rose-500/10 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>

        {error && (
          <div className="mb-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        {!cart || cart.items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/[0.1] bg-black/25 px-4 py-6 text-center">
            <div className="mx-auto mb-2.5 flex h-10 w-10 items-center justify-center rounded-2xl bg-white/[0.04] text-zinc-500">
              <ShoppingBag className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-zinc-200">Your cart is empty</p>
            <p className="mt-1 text-[11px] text-zinc-500">
              Ask Genie to curate a safe meal or add dishes directly.
            </p>
            {onNavigateExplore && (
              <button
                onClick={onNavigateExplore}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-orange-500/40 hover:text-orange-200"
              >
                <Compass className="h-3.5 w-3.5 text-orange-400" />
                Browse Restaurants
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {/* Restaurant & ETA Banner */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-black/30 px-3 py-2.5 text-xs">
              <div className="min-w-0">
                <div className="truncate font-bold text-white">{cart.restaurant_name}</div>
                <div className="truncate text-[11px] text-zinc-500">{cart.delivery_address}</div>
              </div>
              {cart.estimated_eta_minutes && (
                <div className="flex shrink-0 items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2 py-1 font-mono text-[11px] font-semibold text-emerald-300">
                  <Clock className="h-3 w-3" />
                  <span>{cart.estimated_eta_minutes}m</span>
                </div>
              )}
            </div>

            {/* Cart Items */}
            <div className="space-y-2">
              {cart.items.map((item) => (
                <div
                  key={item.dish_id}
                  className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.025] p-2.5 transition hover:border-white/[0.12]"
                >
                  <div className="min-w-0 flex-1 pr-2">
                    <div className="flex items-center gap-2">
                      <VegMarker vegType={item.veg_type} />
                      <span className="truncate text-xs font-semibold text-zinc-100">{item.name}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-400">
                      <span className="font-mono font-medium text-zinc-200">₹{item.unit_price}</span>
                      {item.jain_friendly && (
                        <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                          Jain
                        </span>
                      )}
                      {item.spice_level >= 3 && (
                        <span className="flex items-center gap-0.5 text-orange-400">
                          <Flame className="h-3 w-3" />
                          {item.spice_level}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/30 p-0.5">
                    <button
                      onClick={() => handleQty(item.dish_id, item.quantity - 1)}
                      disabled={busy}
                      className="rounded-lg p-1 text-zinc-300 transition hover:bg-white/10 hover:text-white"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-5 text-center font-mono text-xs font-bold text-white">
                      {item.quantity}
                    </span>
                    <button
                      onClick={() => handleQty(item.dish_id, item.quantity + 1)}
                      disabled={busy}
                      className="rounded-lg p-1 text-zinc-300 transition hover:bg-white/10 hover:text-white"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Visual Budget Meter */}
            <div className="rounded-xl border border-white/[0.06] bg-black/25 p-2.5 text-[11px]">
              <div className="mb-1.5 flex items-center justify-between text-zinc-400">
                <span>Profile Budget Usage</span>
                <span className="font-mono font-semibold text-zinc-200">
                  ₹{cart.total} / ₹{cart.user_budget}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    cart.requires_high_value_confirmation
                      ? 'bg-rose-500'
                      : cart.exceeds_profile_budget
                        ? 'bg-amber-400'
                        : 'bg-gradient-to-r from-emerald-500 to-teal-400'
                  }`}
                  style={{ width: `${budgetPct}%` }}
                />
              </div>
            </div>

            {cart.requires_high_value_confirmation && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-200">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>
                  High-value guardrail: ₹{cart.total} exceeds ₹2,000. Double confirmation required.
                </span>
              </div>
            )}

            {!cart.requires_high_value_confirmation && cart.exceeds_profile_budget && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <span>Exceeds your ₹{cart.user_budget} default budget.</span>
              </div>
            )}

            {/* Totals */}
            <div className="border-t border-white/[0.08] pt-2.5 text-xs">
              <div className="flex justify-between text-zinc-400">
                <span>Delivery</span>
                <span className="font-semibold text-emerald-400">FREE</span>
              </div>
              <div className="mt-1 flex justify-between text-sm font-bold text-white">
                <span>Total</span>
                <span className="font-mono">₹{cart.total}</span>
              </div>
            </div>

            {!confirmPrompt ? (
              <button
                onClick={handlePreview}
                disabled={busy}
                className="w-full rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 py-2.5 text-xs font-bold text-zinc-950 shadow-[0_6px_20px_rgba(249,115,22,0.28)] transition hover:brightness-110 disabled:opacity-50"
              >
                Preview & Checkout →
              </button>
            ) : (
              <div className="animate-fade-up space-y-2.5 rounded-xl border border-orange-500/40 bg-orange-500/10 p-3">
                <div className="flex items-center justify-between text-xs font-semibold text-orange-200">
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-orange-400" />
                    Confirm Order
                  </span>
                  <span className="font-mono text-white">₹{confirmPrompt.total}</span>
                </div>
                <div className="truncate font-mono text-[10px] text-zinc-400">
                  Token: {confirmPrompt.confirmation_id}
                </div>
                {confirmPrompt.requires_high_value_confirmation && (
                  <div className="text-[11px] font-medium text-rose-300">
                    {highValueAck
                      ? `Final check: Click "Confirm ₹${confirmPrompt.total}" to place order.`
                      : `High-value guardrail: Total ₹${confirmPrompt.total} exceeds ₹2,000.`}
                  </div>
                )}
                <div className="flex gap-2">
                  <button
                    onClick={handleConfirmPlace}
                    disabled={busy}
                    className="flex-1 rounded-lg bg-emerald-500 py-2 text-xs font-bold text-zinc-950 transition hover:bg-emerald-400"
                  >
                    {confirmPrompt.requires_high_value_confirmation && !highValueAck
                      ? 'Confirm High-Value Total'
                      : confirmPrompt.requires_high_value_confirmation
                        ? `Confirm ₹${confirmPrompt.total}`
                        : 'Yes, Place Order'}
                  </button>
                  <button
                    onClick={() => {
                      setConfirmPrompt(null);
                      setHighValueAck(false);
                    }}
                    className="rounded-lg border border-white/15 px-3 py-2 text-xs text-zinc-300 transition hover:bg-white/[0.06]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Live Orders & Connected 5-Stage Progress Tracker */}
      <div className="glass-surface rounded-2xl border border-white/[0.08] p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-orange-500/15 text-orange-400">
              <Package className="h-4 w-4" />
            </div>
            <h3 className="text-sm font-bold text-white">Live Order Tracker</h3>
          </div>
          {orders.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
              SSE Live
            </span>
          )}
        </div>

        {orders.length === 0 ? (
          <p className="rounded-xl border border-white/[0.05] bg-black/20 p-4 text-center text-xs text-zinc-500">
            No orders placed yet.
          </p>
        ) : (
          <div className="space-y-3">
            {orders.slice(0, 4).map((ord) => {
              const stageIdx = STAGES.indexOf(ord.status);
              const isCancelled = ord.status === 'CANCELLED';
              const isActive = !isCancelled && ord.status !== 'DELIVERED';
              const progressPct =
                stageIdx <= 0 ? 0 : Math.round((stageIdx / (STAGES.length - 1)) * 100);

              return (
                <div
                  key={ord.id}
                  className="rounded-xl border border-white/[0.07] bg-black/30 p-3 text-xs transition hover:border-white/[0.14]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 truncate">
                      <span className="font-mono font-bold text-white">{ord.id}</span>
                      <span className="ml-2 text-zinc-400">{ord.restaurant_name}</span>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        isCancelled
                          ? 'bg-rose-500/20 text-rose-300'
                          : ord.status === 'DELIVERED'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-orange-500/20 text-orange-300'
                      }`}
                    >
                      {ord.status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  <div className="mt-1.5 text-[11px] text-zinc-400">
                    {ord.items.map((i) => `${i.quantity}x ${i.name}`).join(', ')} ·{' '}
                    <span className="font-mono font-semibold text-zinc-200">₹{ord.total}</span>
                  </div>

                  {!isCancelled && (
                    <div className="relative mt-3.5 pt-0.5">
                      {/* Connecting Track Behind Icons */}
                      <div className="absolute top-3.5 right-4 left-4 h-0.5 bg-white/[0.08]">
                        <div
                          className="h-full bg-gradient-to-r from-emerald-400 to-orange-400 transition-all duration-500"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>

                      <div className="relative grid grid-cols-5 gap-1">
                        {STAGES.map((st, idx) => {
                          const meta = STAGE_META[st as Exclude<OrderStatus, 'CANCELLED'>];
                          const Icon = meta.icon;
                          const done = idx <= stageIdx;
                          const current = idx === stageIdx && isActive;
                          return (
                            <div key={st} className="flex flex-col items-center gap-1" title={meta.label}>
                              <div
                                className={`flex h-6 w-6 items-center justify-center rounded-lg border bg-[#0C0C10] transition-all ${
                                  current
                                    ? 'border-orange-400 text-orange-300 shadow-[0_0_14px_rgba(249,115,22,0.45)]'
                                    : done
                                      ? 'border-emerald-500/60 text-emerald-300'
                                      : 'border-white/[0.08] text-zinc-600'
                                }`}
                              >
                                <Icon className="h-3 w-3" />
                              </div>
                              <span
                                className={`text-[9px] font-medium ${
                                  current
                                    ? 'text-orange-300'
                                    : done
                                      ? 'text-zinc-300'
                                      : 'text-zinc-600'
                                }`}
                              >
                                {meta.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {isActive && (
                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
                      <button
                        onClick={() => handleAdvance(ord.id)}
                        disabled={busy}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:border-orange-500/50 hover:text-orange-200"
                      >
                        <FastForward className="h-3 w-3 text-orange-400" />
                        Simulate Step
                      </button>
                      {['PLACED', 'ACCEPTED', 'PREPARING'].includes(ord.status) && (
                        <button
                          onClick={() => handleCancel(ord.id)}
                          disabled={busy}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/20"
                        >
                          <XCircle className="h-3 w-3" />
                          Cancel
                        </button>
                      )}
                    </div>
                  )}

                  {ord.status === 'DELIVERED' && (
                    <div className="mt-2.5 flex items-center gap-1.5 text-[11px] font-medium text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Delivered smoothly
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
