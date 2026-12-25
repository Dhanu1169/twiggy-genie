import { Check, Copy, LogIn, ShieldCheck, Sparkles, UserPlus, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { api, getSavedToken, saveToken } from '../api';
import { DietType, UserProfile } from '../types';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const ALLERGENS = ['peanut', 'dairy', 'egg', 'gluten', 'shellfish', 'soy', 'tree_nut'];
const DIETS: Array<{ value: DietType; label: string }> = [
  { value: 'veg', label: 'Vegetarian' },
  { value: 'jain', label: 'Jain' },
  { value: 'eggetarian', label: 'Eggetarian' },
  { value: 'nonveg', label: 'Non-Veg' },
];

interface Props {
  open: boolean;
  onClose: () => void;
  user: UserProfile | null;
  onAuthChange: (user: UserProfile | null) => void;
}

export const AuthProfileModal: React.FC<Props> = ({ open, onClose, user, onAuthChange }) => {
  const [tab, setTab] = useState<'profile' | 'login' | 'register'>(user ? 'profile' : 'login');
  const [email, setEmail] = useState('demo@twiggy.in');
  const [password, setPassword] = useState('twiggy123');
  const [name, setName] = useState(user?.name || '');
  const [city, setCity] = useState(user?.city || 'Bengaluru');
  const [address, setAddress] = useState(user?.address || '100 Feet Road, Indiranagar, Bengaluru');
  const [diet, setDiet] = useState<DietType>(user?.diet || 'veg');
  const [allergens, setAllergens] = useState<string[]>(user?.allergens || ['peanut']);
  const [budget, setBudget] = useState<number>(user?.default_budget || 500);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<'token' | 'cursor' | null>(null);

  // Sync modal state whenever user changes or modal opens
  useEffect(() => {
    if (!open) return;
    setError(null);
    if (user) {
      setTab('profile');
      setName(user.name);
      setCity(user.city);
      setAddress(user.address);
      setDiet(user.diet);
      setAllergens(user.allergens || []);
      setBudget(user.default_budget);
    } else {
      setTab('login');
    }
  }, [open, user]);

  if (!open) return null;

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.login(email, password);
      saveToken(res.token);
      onAuthChange(res.user);
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDemoLogin = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.login('demo@twiggy.in', 'twiggy123');
      saveToken(res.token);
      onAuthChange(res.user);
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.register({
        name: name || 'Foodie',
        email,
        password,
        city,
        address,
        diet,
        allergens,
        default_budget: budget,
      });
      saveToken(res.token);
      onAuthChange(res.user);
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.updateProfile({
        name: name || user?.name,
        city,
        address,
        diet,
        allergens,
        default_budget: budget,
      });
      onAuthChange(res.user);
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const token = getSavedToken();

  const copyToken = () => {
    if (!token) return;
    navigator.clipboard.writeText(token);
    setCopied('token');
    setTimeout(() => setCopied(null), 1800);
  };

  const copyCursorSnippet = () => {
    if (!token) return;
    const cfg = {
      mcpServers: {
        'twiggy-genie': {
          url: `${window.location.origin}/mcp`,
          headers: { Authorization: `Bearer ${token}` },
        },
      },
    };
    navigator.clipboard.writeText(JSON.stringify(cfg, null, 2));
    setCopied('cursor');
    setTimeout(() => setCopied(null), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
      <div className="glass-surface animate-fade-up w-full max-w-lg overflow-hidden rounded-3xl border border-white/[0.1] shadow-[0_24px_80px_rgba(0,0,0,0.65)]">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <h2 className="font-bold text-white">
              {user ? 'Safety Profile & MCP Token' : 'Sign In to Twiggy Genie'}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl p-1.5 text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex border-b border-white/[0.08] bg-black/30 px-5 pt-2 text-xs">
          {user && (
            <button
              onClick={() => setTab('profile')}
              className={`border-b-2 px-3 py-2 font-semibold transition ${
                tab === 'profile'
                  ? 'border-orange-500 text-orange-400'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Safety Profile
            </button>
          )}
          <button
            onClick={() => setTab('login')}
            className={`border-b-2 px-3 py-2 font-semibold transition ${
              tab === 'login'
                ? 'border-orange-500 text-orange-400'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Switch / Log In
          </button>
          <button
            onClick={() => setTab('register')}
            className={`border-b-2 px-3 py-2 font-semibold transition ${
              tab === 'register'
                ? 'border-orange-500 text-orange-400'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Create Account
          </button>
        </div>

        <div className="max-h-[75vh] overflow-y-auto p-5">
          {error && (
            <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          {tab === 'login' && (
            <div className="space-y-4">
              <button
                type="button"
                onClick={handleDemoLogin}
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 px-4 py-2.5 text-sm font-bold text-zinc-950 shadow-lg transition hover:brightness-110 disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                1-Click Demo Login (Aarav · Bengaluru · Veg · No Peanut)
              </button>

              <div className="relative py-1 text-center text-xs text-zinc-500">
                <span className="bg-[#121216] px-2">or sign in with email</span>
              </div>

              <form onSubmit={handleLogin} className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-zinc-100 focus:border-orange-500/60 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">Password</label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-zinc-100 focus:border-orange-500/60 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-4 py-2 text-sm font-semibold text-zinc-100 transition hover:bg-white/[0.1]"
                >
                  <LogIn className="h-4 w-4" />
                  Sign In
                </button>
              </form>
            </div>
          )}

          {(tab === 'profile' || tab === 'register') && (
            <form onSubmit={tab === 'profile' ? handleSaveProfile : handleRegister} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">Name</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={user?.name || 'Your name'}
                    className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-zinc-100 focus:border-orange-500/60 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">City</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#121217] px-3 py-2 text-sm text-zinc-100 focus:border-orange-500/60 focus:outline-none"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {tab === 'register' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs text-zinc-400">Email</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-zinc-100 focus:border-orange-500/60 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-zinc-400">Password</label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-zinc-100 focus:border-orange-500/60 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs text-zinc-400">Delivery Address</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-zinc-100 focus:border-orange-500/60 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">Diet Guardrail</label>
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value as DietType)}
                    className="w-full rounded-xl border border-white/10 bg-[#121217] px-3 py-2 text-sm text-zinc-100 focus:border-orange-500/60 focus:outline-none"
                  >
                    {DIETS.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">Default Budget (₹)</label>
                  <input
                    type="number"
                    min={50}
                    max={25000}
                    value={budget}
                    onChange={(e) => setBudget(Number(e.target.value))}
                    className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 font-mono text-sm text-zinc-100 focus:border-orange-500/60 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs text-zinc-400">
                  Blocked Allergens (enforced deterministically in code)
                </label>
                <div className="flex flex-wrap gap-2">
                  {ALLERGENS.map((a) => {
                    const active = allergens.includes(a);
                    return (
                      <button
                        type="button"
                        key={a}
                        onClick={() => toggleAllergen(a)}
                        className={`rounded-xl border px-2.5 py-1 text-xs font-medium transition ${
                          active
                            ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                            : 'border-white/10 bg-black/30 text-zinc-400 hover:border-white/25'
                        }`}
                      >
                        {a.replace('_', ' ')}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-4 py-2.5 text-sm font-bold text-zinc-950 transition hover:brightness-110 disabled:opacity-50"
              >
                {tab === 'register' ? <UserPlus className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
                {tab === 'register' ? 'Create Account' : 'Save Guardrail Profile'}
              </button>

              {tab === 'profile' && token && (
                <div className="space-y-2 rounded-2xl border border-white/[0.08] bg-black/40 p-3.5">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>MCP Bearer Token</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={copyCursorSnippet}
                        className="flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                      >
                        {copied === 'cursor' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        {copied === 'cursor' ? 'Copied JSON' : 'Copy Cursor MCP JSON'}
                      </button>
                      <button
                        type="button"
                        onClick={copyToken}
                        className="flex items-center gap-1 text-orange-400 hover:text-orange-300"
                      >
                        {copied === 'token' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        {copied === 'token' ? 'Copied' : 'Copy Token'}
                      </button>
                    </div>
                  </div>
                  <code className="block truncate font-mono text-[11px] text-zinc-300">{token}</code>
                  <p className="text-[11px] text-zinc-500">
                    Streamable HTTP Endpoint:{' '}
                    <code className="font-mono text-zinc-300">{window.location.origin}/mcp</code>
                  </p>
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
