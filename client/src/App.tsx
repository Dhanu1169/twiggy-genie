import {
  Bot,
  Compass,
  Cpu,
  Layers,
  LogOut,
  MapPin,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api, getLlmOverride, getSavedToken, saveToken } from './api';
import { AuthProfileModal } from './components/AuthProfileModal';
import { CartAndTrackerPanel } from './components/CartAndTrackerPanel';
import { ExploreRestaurants } from './components/ExploreRestaurants';
import { GenieChat } from './components/GenieChat';
import { GroupOrderView } from './components/GroupOrderView';
import { SettingsModal } from './components/SettingsModal';
import { ShowcaseSection } from './components/ShowcaseSection';
import { CartSummary, ContextData, OrderRecord, UserProfile } from './types';

export const App: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const initialGroupCode = params.get('group');

  const [view, setView] = useState<'chat' | 'explore' | 'group' | 'showcase' | 'cart'>(
    initialGroupCode ? 'group' : 'chat'
  );
  const [groupCode, setGroupCode] = useState<string | null>(initialGroupCode);
  const [queuedPrompt, setQueuedPrompt] = useState<{ id: number; text: string } | null>(null);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [context, setContext] = useState<ContextData | null>(null);
  const [liveOrderEvent, setLiveOrderEvent] = useState<OrderRecord | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [serverLlmStatus, setServerLlmStatus] = useState<{
    configured: boolean;
    provider: string | null;
    model: string | null;
  }>({ configured: false, provider: null, model: null });

  const refreshHealth = useCallback(async () => {
    try {
      const h = await api.health();
      setServerLlmStatus({
        configured: h.llmConfigured,
        provider: h.llmProvider,
        model: h.llmModel,
      });
    } catch {
      // ignore
    }
  }, []);

  const refreshUserState = useCallback(async () => {
    const token = getSavedToken();
    if (!token) {
      setUser(null);
      setCart(null);
      setOrders([]);
      setContext(null);
      return;
    }
    try {
      const [{ user: me }, c, o, ctx] = await Promise.all([
        api.me(),
        api.cart(),
        api.orders(),
        api.context(),
      ]);
      setUser(me);
      setCart(c);
      setOrders(o.orders);
      setContext(ctx);
    } catch {
      saveToken(null);
      setUser(null);
    }
  }, []);

  const refreshCartAndOrders = useCallback(async () => {
    if (!getSavedToken()) return;
    try {
      const [c, o] = await Promise.all([api.cart(), api.orders()]);
      setCart(c);
      setOrders(o.orders);
    } catch {
      // ignore
    }
  }, []);

  // Auto-sign-in demo user on first visit if no token saved, so user immediately sees Genie working
  useEffect(() => {
    (async () => {
      await refreshHealth();
      if (!getSavedToken()) {
        try {
          const demo = await api.login('demo@twiggy.in', 'twiggy123');
          saveToken(demo.token);
        } catch {
          // ignore if unavailable
        }
      }
      await refreshUserState();
    })();
  }, [refreshHealth, refreshUserState]);

  // G3: Live order status SSE stream
  useEffect(() => {
    const token = getSavedToken();
    if (!user || !token) return;
    const es = new EventSource(`/api/orders/stream?token=${encodeURIComponent(token)}`);
    es.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if ((data.type === 'order_status' || data.type === 'order_placed') && data.order) {
          setLiveOrderEvent(data.order);
          setOrders((prev) => {
            const exists = prev.some((o) => o.id === data.order.id);
            if (exists) return prev.map((o) => (o.id === data.order.id ? data.order : o));
            return [data.order, ...prev];
          });
        }
      } catch {
        // ignore keepalive parse errors
      }
    };
    return () => es.close();
  }, [user?.id]);

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    saveToken(null);
    setUser(null);
    setCart(null);
    setOrders([]);
    setAuthModalOpen(true);
  };

  const override = getLlmOverride();
  const llmReady = serverLlmStatus.configured || Boolean(override?.apiKey);
  const activeModelLabel = override?.apiKey
    ? `${override.provider}${override.model ? ` · ${override.model}` : ''}`
    : serverLlmStatus.configured
      ? `${serverLlmStatus.provider || 'AI'}${serverLlmStatus.model ? ` · ${serverLlmStatus.model}` : ''}`
      : null;
  const compactAiBadge = override?.apiKey
    ? override.provider
    : serverLlmStatus.configured
      ? serverLlmStatus.model || serverLlmStatus.provider || 'AI Ready'
      : 'Setup AI';

  const activeOrderCount = orders.filter(
    (o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED'
  ).length;

  return (
    <div className="aurora-mesh flex h-screen flex-col overflow-hidden text-zinc-100">
      {/* Sleek Single-Line Studio Header */}
      <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#09090D]/85 px-3 backdrop-blur-2xl sm:px-5">
        {/* Left: Brand & Compact City Pill */}
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="morph-blob relative flex h-9 w-9 shrink-0 items-center justify-center bg-gradient-to-br from-orange-500 via-amber-500 to-orange-600 text-zinc-950 shadow-[0_0_22px_rgba(249,115,22,0.42)] ring-1 ring-white/25">
            <UtensilsCrossed className="h-4.5 w-4.5 stroke-[2.2]" />
            <span className="absolute -right-0.5 -bottom-0.5 flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full border-2 border-[#09090D] bg-emerald-400" />
            </span>
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="whitespace-nowrap text-sm font-extrabold tracking-tight text-white sm:text-[15px]">
                Twiggy <span className="text-knockout">Genie</span>
              </span>
              <span className="text-neon-glow hidden items-center gap-1 rounded-full border border-orange-500/35 bg-orange-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold sm:inline-flex">
                <Sparkles className="h-2.5 w-2.5 text-orange-400" />
                MCP v1
              </span>
            </div>

            {user && (
              <button
                onClick={() => setAuthModalOpen(true)}
                className="underline-reveal group flex items-center gap-1 text-[11px] text-zinc-400 transition hover:text-zinc-200"
              >
                <MapPin className="h-3 w-3 shrink-0 text-orange-400" />
                <span className="font-medium text-zinc-300">{user.city}</span>
                <span className="hidden max-w-[140px] truncate text-zinc-500 2xl:inline">
                  · {user.address}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Center: Floating Segmented Workspace Switcher */}
        <nav className="flex shrink-0 items-center gap-1 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-1 shadow-inner">
          <button
            onClick={() => setView('chat')}
            className={`ripple-btn flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-all sm:px-3 ${
              view === 'chat'
                ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-zinc-950 shadow-[0_2px_14px_rgba(249,115,22,0.35)]'
                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Genie Chat</span>
            <span className="md:hidden">Chat</span>
          </button>

          <button
            onClick={() => setView('explore')}
            className={`ripple-btn flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-all sm:px-3 ${
              view === 'explore'
                ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-zinc-950 shadow-[0_2px_14px_rgba(249,115,22,0.35)]'
                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
            }`}
          >
            <Compass className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Explore Menu</span>
            <span className="md:hidden">Menu</span>
          </button>

          <button
            onClick={() => setView('group')}
            className={`ripple-btn flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-all sm:px-3 ${
              view === 'group'
                ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-zinc-950 shadow-[0_2px_14px_rgba(249,115,22,0.35)]'
                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Group Order</span>
            <span className="md:hidden">Group</span>
          </button>

          <button
            onClick={() => setView('showcase')}
            className={`ripple-btn flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-all sm:px-3 ${
              view === 'showcase'
                ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-zinc-950 shadow-[0_2px_14px_rgba(249,115,22,0.35)]'
                : 'text-orange-200/90 hover:bg-white/[0.05] hover:text-white'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span className="hidden md:inline">UI Studio</span>
            <span className="md:hidden">Studio</span>
          </button>

          <button
            onClick={() => setView('cart')}
            className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-all lg:hidden ${
              view === 'cart'
                ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-zinc-950 shadow-[0_2px_14px_rgba(249,115,22,0.35)]'
                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
            }`}
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            <span>
              {cart && cart.item_count > 0 ? cart.item_count : 'Cart'}
              {activeOrderCount > 0 ? ` · ${activeOrderCount}` : ''}
            </span>
          </button>
        </nav>

        {/* Right: Compact AI Pill + Safety Profile + Controls */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            onClick={() => setSettingsOpen(true)}
            title={activeModelLabel ? `Active LLM: ${activeModelLabel}` : 'Configure LLM Provider'}
            className={`hidden items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition xl:flex ${
              llmReady
                ? 'border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:border-orange-500/40 hover:text-white'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                llmReady ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'animate-pulse bg-amber-400'
              }`}
            />
            <Cpu className="h-3.5 w-3.5 shrink-0 text-orange-400" />
            <span className="max-w-[115px] truncate">{compactAiBadge}</span>
          </button>

          {user ? (
            <button
              onClick={() => setAuthModalOpen(true)}
              className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-xs transition hover:border-emerald-500/40 hover:bg-white/[0.06]"
            >
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5" />
              </div>
              <div className="hidden text-left md:block">
                <div className="max-w-[130px] truncate font-semibold leading-tight text-zinc-100">
                  {user.name}
                </div>
                <div className="text-[10px] leading-tight whitespace-nowrap text-zinc-400">
                  <span className="font-semibold text-emerald-300">{user.diet.toUpperCase()}</span>
                  {' · '}₹{user.default_budget}
                  {user.allergens.length > 0 ? ` · No ${user.allergens[0]}` : ''}
                  {user.allergens.length > 1 ? ` +${user.allergens.length - 1}` : ''}
                </div>
              </div>
            </button>
          ) : (
            <button
              onClick={() => setAuthModalOpen(true)}
              className="rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-3 py-1.5 text-xs font-bold text-zinc-950 shadow-lg hover:brightness-110"
            >
              Sign In
            </button>
          )}

          <button
            onClick={() => setSettingsOpen(true)}
            title="LLM Settings"
            className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-2 text-zinc-300 transition hover:border-orange-500/50 hover:bg-white/[0.06] hover:text-white"
          >
            <Settings className="h-4 w-4" />
          </button>

          {user && (
            <button
              onClick={handleLogout}
              title="Log out"
              className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-2 text-zinc-400 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* Main Split Workspace — min-h-0 guarantees zero top/bottom clipping */}
      <main className="flex flex-1 min-h-0 overflow-hidden">
        <section className="flex flex-1 min-w-0 min-h-0 flex-col overflow-hidden border-r border-white/[0.07]">
          {view === 'chat' && (
            <GenieChat
              user={user}
              cart={cart}
              context={context}
              liveOrderEvent={liveOrderEvent}
              llmReady={llmReady}
              activeModelLabel={activeModelLabel}
              queuedPrompt={queuedPrompt}
              onPromptConsumed={() => setQueuedPrompt(null)}
              onCartRefresh={refreshCartAndOrders}
              onOpenAuth={() => setAuthModalOpen(true)}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          )}
          {view === 'explore' && (
            <ExploreRestaurants
              user={user}
              onCartChanged={refreshCartAndOrders}
              onGroupCreated={(code) => {
                setGroupCode(code);
                setView('group');
              }}
            />
          )}
          {view === 'group' && (
            <GroupOrderView
              initialCode={groupCode}
              user={user}
              onImportedToCart={refreshCartAndOrders}
            />
          )}
          {view === 'showcase' && (
            <ShowcaseSection
              onLaunchPrompt={(text) => {
                setView('chat');
                setQueuedPrompt({ id: Date.now(), text });
              }}
            />
          )}
          {view === 'cart' && (
            <CartAndTrackerPanel
              cart={cart}
              orders={orders}
              onRefresh={refreshCartAndOrders}
              onNavigateExplore={() => setView('explore')}
            />
          )}
        </section>

        <aside className="hidden min-h-0 shrink-0 flex-col overflow-hidden bg-[#08080C]/80 lg:flex lg:w-[375px] xl:w-[410px]">
          <CartAndTrackerPanel
            cart={cart}
            orders={orders}
            onRefresh={refreshCartAndOrders}
            onNavigateExplore={() => setView('explore')}
          />
        </aside>
      </main>

      <AuthProfileModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        user={user}
        onAuthChange={async (u) => {
          setUser(u);
          await refreshUserState();
        }}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        serverLlmStatus={serverLlmStatus}
        onUpdated={refreshHealth}
      />
    </div>
  );
};

export default App;
