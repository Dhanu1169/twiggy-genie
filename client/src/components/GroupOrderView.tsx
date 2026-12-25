import { Check, Copy, Plus, ShieldAlert, ShoppingCart, Users } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { GroupOrderData, UserProfile } from '../types';

const ALLERGENS = ['peanut', 'dairy', 'egg', 'gluten', 'shellfish', 'soy', 'tree_nut'];

interface Props {
  initialCode?: string | null;
  user: UserProfile | null;
  onImportedToCart: () => Promise<void>;
}

export const GroupOrderView: React.FC<Props> = ({ initialCode, user, onImportedToCart }) => {
  const [codeInput, setCodeInput] = useState(initialCode || '');
  const [activeCode, setActiveCode] = useState(initialCode || '');
  const [data, setData] = useState<GroupOrderData | null>(null);
  const [friendName, setFriendName] = useState(user?.name || '');
  const [friendAllergens, setFriendAllergens] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadGroup = async (code: string) => {
    if (!code.trim()) return;
    setError(null);
    try {
      const res = await api.getGroupOrder(code.trim());
      setData(res);
      setActiveCode(res.group.code);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    if (initialCode) loadGroup(initialCode);
  }, [initialCode]);

  useEffect(() => {
    if (user?.name && !friendName) setFriendName(user.name);
  }, [user?.name]);

  const toggleAllergen = (a: string) => {
    setFriendAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleAddFriendItem = async (dishId: string) => {
    if (!activeCode) return;
    setError(null);
    setNotice(null);
    try {
      await api.addGroupItem(activeCode, {
        participant_name: friendName.trim() || 'Friend',
        participant_allergens: friendAllergens,
        dish_id: dishId,
        quantity: 1,
      });
      await loadGroup(activeCode);
      setNotice('Added item to shared group order!');
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleImport = async () => {
    if (!activeCode) return;
    setError(null);
    setNotice(null);
    try {
      const res = await api.importGroupOrder(activeCode);
      await onImportedToCart();
      setNotice(
        res.skipped.length > 0
          ? `Imported items to host cart (${res.skipped.length} item(s) skipped by host guardrails).`
          : 'Imported all group items into your Twiggy cart! Ready to preview & confirm.'
      );
    } catch (err: any) {
      setError(err.message);
    }
  };

  const shareUrl = activeCode ? `${window.location.origin}/?group=${activeCode}` : '';

  const copyLink = () => {
    if (!shareUrl) return;
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-5">
      <div className="mx-auto max-w-5xl space-y-4">
        <div className="glass-surface rounded-2xl border border-white/[0.08] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-orange-500/15 text-orange-400">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-bold text-white">Group Orders (Shared Link)</h2>
                <p className="text-xs text-zinc-400">
                  Launch a group order from Explore Menu, share the code with friends, and import safely into your cart.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="Enter group code (e.g. GRP-A1B2C3)"
                className="rounded-xl border border-white/[0.1] bg-black/40 px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-orange-500/60 focus:outline-none"
              />
              <button
                onClick={() => loadGroup(codeInput)}
                className="rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-3.5 py-2 text-xs font-bold text-zinc-950 transition hover:brightness-110"
              >
                Open Group
              </button>
            </div>
          </div>

          {error && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-200">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              {error}
            </div>
          )}
          {notice && (
            <div className="mt-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-xs text-emerald-200">
              {notice}
            </div>
          )}
        </div>

        {data && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="space-y-4 lg:col-span-2">
              <div className="glass-surface rounded-2xl border border-white/[0.08] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs font-semibold text-orange-400">
                      {data.group.code}
                    </span>
                    <h3 className="text-base font-bold text-white">
                      {data.group.restaurant_name} · {data.group.city}
                    </h3>
                    <p className="text-xs text-zinc-400">Hosted by {data.group.host_name}</p>
                  </div>
                  <button
                    onClick={copyLink}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-orange-500/50"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copied ? 'Link Copied' : 'Copy Share Link'}
                  </button>
                </div>

                <div className="mb-3 grid grid-cols-1 gap-3 rounded-xl border border-white/[0.07] bg-black/30 p-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-400">Your Name</label>
                    <input
                      type="text"
                      value={friendName}
                      onChange={(e) => setFriendName(e.target.value)}
                      placeholder="e.g. Priya"
                      className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-orange-500/60 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-400">Your Allergens</label>
                    <div className="flex flex-wrap gap-1">
                      {ALLERGENS.map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition ${
                            friendAllergens.includes(a)
                              ? 'bg-rose-500/25 text-rose-200 ring-1 ring-rose-500/50'
                              : 'bg-white/[0.06] text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {a.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                  {data.menu.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.025] p-2.5 transition hover:border-white/15"
                    >
                      <div>
                        <div className="text-sm font-semibold text-zinc-100">{d.name}</div>
                        <div className="text-xs text-zinc-400">
                          <span className="font-mono font-semibold text-zinc-200">₹{d.price}</span> ·{' '}
                          {d.veg_type}
                          {d.allergens.length > 0 && ` · Allergens: ${d.allergens.join(', ')}`}
                        </div>
                      </div>
                      <button
                        onClick={() => handleAddFriendItem(d.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-orange-500 to-amber-500 px-3 py-1.5 text-xs font-bold text-zinc-950 transition hover:brightness-110"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="glass-surface h-fit rounded-2xl border border-white/[0.08] p-4">
              <h3 className="mb-3 text-sm font-bold text-white">
                Shared Group Basket ({data.group.items.length})
              </h3>
              {data.group.items.length === 0 ? (
                <p className="text-xs text-zinc-500">No friend items added yet.</p>
              ) : (
                <div className="space-y-2">
                  {data.group.items.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-white/[0.07] bg-black/30 p-2.5 text-xs"
                    >
                      <div className="flex justify-between font-semibold text-zinc-200">
                        <span>
                          {item.quantity}x {item.dish_name}
                        </span>
                        <span className="font-mono">₹{item.line_total}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-orange-400">
                        Added by {item.participant_name}
                      </div>
                    </div>
                  ))}

                  <div className="flex justify-between border-t border-white/[0.08] pt-2.5 text-sm font-bold text-white">
                    <span>Group Total</span>
                    <span className="font-mono">₹{data.group.total}</span>
                  </div>

                  {user && (
                    <button
                      onClick={handleImport}
                      className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2 text-xs font-bold text-zinc-950 transition hover:bg-emerald-400"
                    >
                      <ShoppingCart className="h-3.5 w-3.5" />
                      Host: Import to My Cart
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
