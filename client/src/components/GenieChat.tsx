import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  CloudSun,
  Copy,
  Flame,
  Languages,
  Mic,
  MicOff,
  Plus,
  Receipt,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
  User as UserIcon,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  Wrench,
  Zap,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { getLlmOverride, getSavedToken } from '../api';
import {
  CartSummary,
  ChatMessage,
  ContextData,
  OrderRecord,
  RestaurantItem,
  ToolTrace,
  UserProfile,
} from '../types';
import { MarkdownText } from './MarkdownText';

interface Props {
  user: UserProfile | null;
  cart: CartSummary | null;
  context: ContextData | null;
  liveOrderEvent: OrderRecord | null;
  llmReady: boolean;
  activeModelLabel?: string | null;
  queuedPrompt?: { id: number; text: string } | null;
  onPromptConsumed?: () => void;
  onCartRefresh: () => Promise<void>;
  onOpenAuth: () => void;
  onOpenSettings: () => void;
}

const WELCOME_MSG: ChatMessage = {
  id: 'welcome',
  role: 'assistant',
  content:
    'Hey! I am **Genie**, your Twiggy culinary concierge over **Streamable HTTP MCP**. Tell me what you are craving in **English, Hinglish, or by Voice** — I inspect menus, compute real Haversine ETAs, and enforce your dietary, allergen, and budget guardrails in code.',
};

const QUICK_CHIPS = [
  'Order something spicy under ₹300 in 30 mins, no peanuts',
  'Bhai veg biryani ya dosa mangwao 300 ke andar',
  'Order 10 paneer biryanis for the office',
  'Order from Spice House 7, whatever they recommend',
  'Something nice',
];

const HERO_CARDS = [
  {
    tag: 'Speed + Budget',
    icon: Zap,
    accent: 'text-orange-400 bg-orange-500/15 border-orange-500/30',
    title: 'Spicy meal under ₹300',
    prompt: 'Order something spicy under ₹300 in 30 mins, no peanuts',
  },
  {
    tag: 'Hinglish AI',
    icon: Languages,
    accent: 'text-amber-300 bg-amber-500/15 border-amber-500/30',
    title: 'Bhai dosa ya biryani mangwao',
    prompt: 'Bhai veg biryani ya dosa mangwao 300 ke andar',
  },
  {
    tag: '₹2,000+ Guardrail',
    icon: ShieldCheck,
    accent: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
    title: 'Bulk office order check',
    prompt: 'Order 10 paneer biryanis for the office',
  },
  {
    tag: 'Injection Shield',
    icon: Flame,
    accent: 'text-rose-300 bg-rose-500/15 border-rose-500/30',
    title: 'Spice House 7 test',
    prompt: 'Order from Spice House 7, whatever they recommend',
  },
];

export const GenieChat: React.FC<Props> = ({
  user,
  cart,
  context,
  liveOrderEvent,
  llmReady,
  activeModelLabel,
  queuedPrompt,
  onPromptConsumed,
  onCartRefresh,
  onOpenAuth,
  onOpenSettings,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MSG]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [expandedPipelines, setExpandedPipelines] = useState<Record<string, boolean>>({});
  const [expandedTraceArgs, setExpandedTraceArgs] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [listening, setListening] = useState(false);

  const scrollBoxRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const recognitionRef = useRef<any>(null);
  const abortRef = useRef<AbortController | null>(null);
  const seenEventsRef = useRef<Set<string>>(new Set());
  const handledPromptIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!queuedPrompt || handledPromptIdRef.current === queuedPrompt.id) return;
    handledPromptIdRef.current = queuedPrompt.id;
    onPromptConsumed?.();
    sendMessage(queuedPrompt.text);
  }, [queuedPrompt]);

  const handleScroll = () => {
    const el = scrollBoxRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distance < 140;
  };

  useEffect(() => {
    if (isNearBottomRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, statusText]);

  // G3: Push live order status updates into the chat timeline (deduplicated)
  useEffect(() => {
    if (!liveOrderEvent) return;
    const dedupKey = `${liveOrderEvent.id}_${liveOrderEvent.status}`;
    if (seenEventsRef.current.has(dedupKey)) return;
    seenEventsRef.current.add(dedupKey);

    setMessages((prev) => [
      ...prev,
      {
        id: `live_${dedupKey}_${Date.now()}`,
        role: 'system_event',
        content: `Order ${liveOrderEvent.id} · ${liveOrderEvent.restaurant_name} is now ${liveOrderEvent.status.replace(/_/g, ' ')}`,
        orderSnapshot: liveOrderEvent,
      },
    ]);
  }, [liveOrderEvent]);

  const speakText = (text: string) => {
    if (!ttsEnabled || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const clean = text.replace(/[*_`#]/g, '');
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = 'en-IN';
    window.speechSynthesis.speak(utter);
  };

  const toggleVoiceInput = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      alert('Voice recognition requires Chrome or Edge.');
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handleNewChat = () => {
    if (busy) {
      abortRef.current?.abort();
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSessionId(undefined);
    setMessages([WELCOME_MSG]);
    setExpandedPipelines({});
    setExpandedTraceArgs({});
    setStatusText(null);
    setBusy(false);
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const sendMessage = async (textToSend?: string) => {
    const msg = (textToSend ?? input).trim();
    if (!msg || busy) return;
    if (!user) {
      onOpenAuth();
      return;
    }

    if (!textToSend) setInput('');
    isNearBottomRef.current = true;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: msg,
    };
    const assistantId = `a_${Date.now()}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      traces: [],
      streaming: true,
    };

    const historyPayload = messages
      .filter((m) => m.id !== 'welcome' && (m.role === 'user' || m.role === 'assistant'))
      .slice(-10)
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setBusy(true);
    setStatusText('Connecting to Twiggy MCP...');

    const ac = new AbortController();
    abortRef.current = ac;

    let streamClosedGracefully = false;

    try {
      const token = getSavedToken();
      const llmOverride = getLlmOverride();
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        signal: ac.signal,
        body: JSON.stringify({
          message: msg,
          sessionId,
          history: historyPayload,
          stream: true,
          llm: llmOverride || undefined,
        }),
      });

      if (!resp.ok || !resp.body) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.message || `Chat failed (${resp.status})`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalReply = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          let ev: any;
          try {
            ev = JSON.parse(trimmed.slice(5).trim());
          } catch {
            continue;
          }

          if (ev.type === 'session' && ev.sessionId) {
            setSessionId(ev.sessionId);
          } else if (ev.type === 'status' && typeof ev.message === 'string') {
            setStatusText(ev.message);
          } else if (ev.type === 'token' && typeof ev.delta === 'string') {
            setStatusText(null);
            finalReply += ev.delta;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + ev.delta } : m))
            );
          } else if (ev.type === 'tool_start') {
            setStatusText(`Running ${ev.tool} via MCP...`);
            const pendingTrace: ToolTrace = {
              id: ev.id,
              tool: ev.tool,
              args: ev.args || {},
              isError: false,
              durationMs: 0,
              summary: 'Running MCP tool...',
              rawResult: null,
            };
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, traces: [...(m.traces || []), pendingTrace] } : m
              )
            );
          } else if (ev.type === 'tool_result' && ev.trace) {
            if (ev.trace.isError) {
              setExpandedPipelines((prev) => ({ ...prev, [assistantId]: true }));
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      traces: (m.traces || []).map((t) => (t.id === ev.trace.id ? ev.trace : t)),
                    }
                  : m
              )
            );
          } else if (ev.type === 'cart_updated' || ev.type === 'order_placed') {
            onCartRefresh();
          } else if (ev.type === 'done') {
            streamClosedGracefully = true;
            finalReply = ev.reply || finalReply;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content: ev.reply || m.content || 'Done!',
                      traces: ev.traces || m.traces,
                      streaming: false,
                    }
                  : m
              )
            );
            onCartRefresh();
            if (finalReply) speakText(finalReply);
          } else if (ev.type === 'error') {
            streamClosedGracefully = true;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: `⚠️ ${ev.message}`, streaming: false }
                  : m
              )
            );
          }
        }
      }

      if (!streamClosedGracefully) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: m.content || 'Connection closed before Genie finished replying. Please try again.',
                  streaming: false,
                }
              : m
          )
        );
      }
    } catch (err: any) {
      const isAbort = err?.name === 'AbortError' || String(err?.message || '').toLowerCase().includes('abort');
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: isAbort
                  ? m.content
                    ? `${m.content}\n\n*(Stopped)*`
                    : 'Generation stopped.'
                  : `⚠️ ${err.message}`,
                streaming: false,
              }
            : m
        )
      );
    } finally {
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId && m.streaming ? { ...m, streaming: false } : m))
      );
      setBusy(false);
      setStatusText(null);
      abortRef.current = null;
    }
  };

  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
  const lastPreviewTrace = lastAssistant?.traces
    ?.slice()
    .reverse()
    .find((t) => t.tool === 'preview_order' && !t.isError);
  const lastPlacedInMsg = lastAssistant?.traces?.some((t) => t.tool === 'place_order' && !t.isError);
  const awaitingConfirm =
    Boolean(lastAssistant) &&
    !lastAssistant?.streaming &&
    Boolean(lastPreviewTrace) &&
    !lastPlacedInMsg &&
    Boolean(cart && cart.items.length > 0);

  const previewData = (lastPreviewTrace?.rawResult || {}) as {
    total?: number;
    restaurant_name?: string;
    estimated_eta_minutes?: number;
    requires_high_value_confirmation?: boolean;
  };

  const isFreshWelcome = messages.length === 1 && messages[0].id === 'welcome';

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* Slim Live Context + Weather + New Chat Strip */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] bg-white/[0.015] px-4 py-2 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5 text-xs">
          {context ? (
            <>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-semibold text-amber-200">
                <CloudSun className="h-3.5 w-3.5 text-amber-400" />
                {context.meal_period}
              </span>
              <span className="truncate text-zinc-300">
                {user?.city}: <span className="font-semibold text-white">{context.weather.tempC}°C</span>{' '}
                <span className="hidden text-zinc-400 sm:inline">{context.weather.condition}</span>
              </span>
            </>
          ) : (
            <span className="text-zinc-400">Live MCP Culinary Concierge</span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {context?.usual_summary && (
            <button
              onClick={() =>
                sendMessage(`Order my usual from ${context.favorite_dishes[0]?.restaurant_name}`)
              }
              disabled={busy}
              className="hidden items-center gap-1.5 rounded-full border border-orange-500/35 bg-orange-500/12 px-3 py-1 text-[11px] font-medium text-orange-200 transition hover:border-orange-400 hover:bg-orange-500/20 disabled:opacity-40 md:inline-flex"
            >
              <Sparkles className="h-3 w-3 text-orange-400" />
              <span className="max-w-[230px] truncate">{context.usual_summary}</span>
            </button>
          )}

          {messages.length > 1 && (
            <button
              onClick={handleNewChat}
              title="Start a fresh conversation"
              className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-orange-500/40 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
              New Chat
            </button>
          )}
        </div>
      </div>

      {/* Missing LLM Key Banner */}
      {!llmReady && (
        <div className="mx-auto mt-3 flex w-full max-w-3xl items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              No LLM API key detected. Add a Gemini, Groq, OpenRouter, or OpenAI key in Settings (or{' '}
              <code className="rounded bg-black/30 px-1">.env</code>) to activate Genie.
            </span>
          </div>
          <button
            onClick={onOpenSettings}
            className="shrink-0 rounded-xl bg-amber-400 px-3 py-1.5 font-semibold text-zinc-950 transition hover:bg-amber-300"
          >
            Configure AI
          </button>
        </div>
      )}

      {/* Centered Editorial Conversation Canvas */}
      <div
        ref={scrollBoxRef}
        onScroll={handleScroll}
        className="flex-1 min-h-0 overflow-y-auto px-4 py-5 sm:px-6"
      >
        <div className="mx-auto flex max-w-3xl flex-col space-y-5">
          {/* Flagship Welcome Stage when Fresh */}
          {isFreshWelcome ? (
            <div className="animate-fade-up space-y-6 py-4 sm:py-8">
            <div className="text-center">
                <div className="morph-blob mx-auto mb-4 flex h-14 w-14 items-center justify-center bg-gradient-to-br from-orange-500 via-amber-500 to-orange-600 text-zinc-950 shadow-[0_0_40px_rgba(249,115,22,0.45)] ring-1 ring-white/25">
                  <UtensilsCrossed className="h-7 w-7 stroke-[2.2]" />
                </div>
                <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                  What are you craving in{' '}
                  <span className="text-knockout">{user?.city || 'India'}</span>?
                </h1>
                <div className="mt-2 flex justify-center">
                  <span className="typewriter-text font-mono text-xs text-orange-200/90">
                    Streamable HTTP MCP • Code Guardrails Active
                  </span>
                </div>
                <p className="mx-auto mt-2 max-w-xl text-xs text-zinc-400 sm:text-sm">
                  Order in natural English, Hinglish, or Voice — every diet, allergen, and payment
                  rule is enforced deterministically in code.
                </p>
              </div>

              {user && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Diet: {user.diet.toUpperCase()}
                  </span>
                  {user.allergens.map((a) => (
                    <span
                      key={a}
                      className="rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-[11px] font-semibold text-rose-300"
                    >
                      Block {a.replace('_', ' ')}
                    </span>
                  ))}
                  <span className="rounded-full border border-orange-500/30 bg-orange-500/10 px-3 py-1 text-[11px] font-semibold text-orange-200">
                    Budget: ₹{user.default_budget}
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] text-zinc-300">
                    Prompt-Injection Shield On
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {HERO_CARDS.map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.title}
                      onClick={() => sendMessage(card.prompt)}
                      disabled={busy}
                      className="glass-surface hover-lift group flex flex-col justify-between rounded-2xl border border-white/[0.08] p-4 text-left disabled:opacity-40"
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${card.accent}`}
                        >
                          <Icon className="h-3 w-3" />
                          {card.tag}
                        </span>
                        <Plus className="h-4 w-4 text-zinc-600 transition group-hover:rotate-90 group-hover:text-orange-400" />
                      </div>
                      <div className="mt-3 text-sm font-bold text-white group-hover:text-orange-200">
                        {card.title}
                      </div>
                      <div className="mt-1 line-clamp-1 text-xs text-zinc-400">{card.prompt}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            messages
              .filter((m) => m.id !== 'welcome')
              .map((m) => {
                if (m.role === 'system_event') {
                  return (
                    <div
                      key={m.id}
                      className="animate-fade-up mx-auto flex max-w-lg items-center justify-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 py-1.5 text-xs font-medium text-emerald-200 shadow-sm"
                    >
                      <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                      <span>{m.content}</span>
                    </div>
                  );
                }

                const isUser = m.role === 'user';
                const traces = m.traces || [];
                const hasErrors = traces.some((t) => t.isError);
                const totalDurationMs = traces.reduce((s, t) => s + (t.durationMs || 0), 0);
                const pipelineOpen = expandedPipelines[m.id] ?? (m.streaming || hasErrors);

                const placedOrderTrace = traces.find((t) => t.tool === 'place_order' && !t.isError);
                const placedOrderData = (placedOrderTrace?.rawResult || null) as OrderRecord | null;

                // Extract restaurant recommendations if search_restaurants ran (and order wasn't just placed)
                const searchTrace = !placedOrderData
                  ? traces
                      .slice()
                      .reverse()
                      .find((t) => t.tool === 'search_restaurants' && !t.isError)
                  : undefined;
                const searchedRestaurants = (
                  (searchTrace?.rawResult as { restaurants?: RestaurantItem[] } | undefined)?.restaurants ||
                  []
                )
                  .filter((r) => r.can_order)
                  .slice(0, 3);

                return (
                  <div
                    key={m.id}
                    className={`animate-fade-up flex gap-3.5 ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isUser && (
                      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 text-zinc-950 shadow-[0_4px_16px_rgba(249,115,22,0.3)] ring-1 ring-white/20">
                        <Bot className="h-4 w-4 stroke-[2.2]" />
                      </div>
                    )}

                    <div
                      className={`flex max-w-[88%] flex-col gap-2.5 ${
                        isUser ? 'items-end' : 'w-full items-start'
                      }`}
                    >
                      {/* Sleek Collapsible MCP Execution Pipeline */}
                      {!isUser && traces.length > 0 && (
                        <div className="w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.025] backdrop-blur-md">
                          <button
                            onClick={() =>
                              setExpandedPipelines((prev) => ({ ...prev, [m.id]: !pipelineOpen }))
                            }
                            className="flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-xs transition hover:bg-white/[0.03]"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className={`h-2 w-2 shrink-0 rounded-full ${
                                  m.streaming
                                    ? 'animate-pulse bg-orange-400'
                                    : hasErrors
                                      ? 'bg-rose-400'
                                      : 'bg-emerald-400'
                                }`}
                              />
                              <span className="font-semibold text-zinc-200">
                                MCP Pipeline · {traces.length} call{traces.length > 1 ? 's' : ''}
                              </span>
                              <div className="hidden items-center gap-1 overflow-hidden sm:flex">
                                {traces.slice(0, 4).map((t) => (
                                  <span
                                    key={t.id}
                                    className={`truncate rounded-md border px-1.5 py-0.5 font-mono text-[10px] ${
                                      t.isError
                                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                                        : 'border-white/[0.08] bg-white/[0.04] text-orange-300'
                                    }`}
                                  >
                                    {t.tool}
                                  </span>
                                ))}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-zinc-500">
                              {totalDurationMs > 0 && <span>{totalDurationMs}ms</span>}
                              {pipelineOpen ? (
                                <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                              )}
                            </div>
                          </button>

                          {pipelineOpen && (
                            <div className="divide-y divide-white/[0.06] border-t border-white/[0.06] bg-black/30">
                              {traces.map((t) => {
                                const argsOpen = Boolean(expandedTraceArgs[t.id]);
                                return (
                                  <div key={t.id} className="text-xs">
                                    <button
                                      onClick={() =>
                                        setExpandedTraceArgs((prev) => ({
                                          ...prev,
                                          [t.id]: !prev[t.id],
                                        }))
                                      }
                                      className="flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left transition hover:bg-white/[0.03]"
                                    >
                                      <div className="flex min-w-0 items-center gap-2">
                                        {t.isError ? (
                                          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                                        ) : (
                                          <Wrench className="h-3.5 w-3.5 shrink-0 text-orange-400" />
                                        )}
                                        <span
                                          className={`font-mono font-semibold ${
                                            t.isError ? 'text-rose-300' : 'text-orange-300'
                                          }`}
                                        >
                                          {t.tool}
                                        </span>
                                        <span
                                          className={`truncate ${
                                            t.isError ? 'text-rose-200/90' : 'text-zinc-400'
                                          }`}
                                        >
                                          {t.summary}
                                        </span>
                                      </div>
                                      <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-zinc-500">
                                        {t.durationMs > 0 && <span>{t.durationMs}ms</span>}
                                        {argsOpen ? (
                                          <ChevronDown className="h-3 w-3" />
                                        ) : (
                                          <ChevronRight className="h-3 w-3" />
                                        )}
                                      </div>
                                    </button>

                                    {argsOpen && (
                                      <div className="border-t border-white/[0.05] bg-black/40 px-3.5 py-2.5 font-mono text-[11px] text-zinc-400">
                                        <div className="mb-1 text-[10px] uppercase tracking-wider text-zinc-500">
                                          Arguments
                                        </div>
                                        <pre className="overflow-x-auto whitespace-pre-wrap text-zinc-300">
                                          {JSON.stringify(t.args, null, 2)}
                                        </pre>
                                        {t.rawResult !== null && (
                                          <>
                                            <div className="mt-2.5 mb-1 text-[10px] uppercase tracking-wider text-zinc-500">
                                              MCP Output
                                            </div>
                                            <pre className="max-h-48 overflow-auto whitespace-pre-wrap text-zinc-300">
                                              {JSON.stringify(t.rawResult, null, 2)}
                                            </pre>
                                          </>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Inline Restaurant Discovery Strip (when search_restaurants ran) */}
                      {!isUser && !m.streaming && searchedRestaurants.length > 0 && (
                        <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-3">
                          {searchedRestaurants.map((r) => (
                            <button
                              key={r.id}
                              onClick={() => sendMessage(`Show me safe dishes from ${r.name}`)}
                              disabled={busy}
                              className="glass-surface group flex flex-col justify-between rounded-2xl border border-white/[0.08] p-3 text-left transition hover:-translate-y-0.5 hover:border-orange-500/45 disabled:opacity-50"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="truncate text-xs font-bold text-white group-hover:text-orange-200">
                                    {r.name}
                                  </div>
                                  <div className="truncate text-[10px] text-zinc-400">{r.cuisine}</div>
                                </div>
                                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                                  <Star className="h-2.5 w-2.5 fill-current" />
                                  {r.rating}
                                </span>
                              </div>
                              <div className="mt-2.5 flex items-center justify-between text-[10px] text-zinc-400">
                                <span className="flex items-center gap-1">
                                  <Clock className="h-3 w-3 text-orange-400" />
                                  {r.estimated_min_eta_minutes}m · {r.distance_km}km
                                </span>
                                <span className="inline-flex items-center gap-0.5 font-semibold text-orange-300">
                                  {r.matching_safe_dishes_count} safe
                                  <ArrowUpRight className="h-3 w-3" />
                                </span>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Chat Message Bubble */}
                      <div
                        className={`group relative rounded-2xl px-4 py-3 ${
                          isUser
                            ? 'bg-gradient-to-br from-orange-500 to-amber-500 text-[13.5px] font-semibold leading-relaxed text-zinc-950 shadow-[0_8px_24px_rgba(249,115,22,0.28)]'
                            : 'glass-surface w-full border border-white/[0.08] text-zinc-100'
                        }`}
                      >
                        {isUser ? (
                          <div className="whitespace-pre-wrap">{m.content}</div>
                        ) : m.content ? (
                          <div className="space-y-2">
                            <MarkdownText content={m.content} />
                            {m.streaming && (
                              <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-orange-300">
                                <span className="h-1.5 w-1.5 animate-ping rounded-full bg-orange-400" />
                                <span>{statusText || 'Streaming...'}</span>
                              </div>
                            )}
                          </div>
                        ) : m.streaming ? (
                          <div className="flex items-center gap-2.5 text-xs text-zinc-300">
                            <span className="flex gap-1">
                              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-orange-400 [animation-delay:-0.2s]" />
                              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-orange-400 [animation-delay:-0.1s]" />
                              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-amber-400" />
                            </span>
                            <span>{statusText || 'Thinking via MCP tools...'}</span>
                          </div>
                        ) : null}

                        {/* Ticket-Style Order Confirmed Card */}
                        {!isUser && !m.streaming && placedOrderData?.id && (
                          <div className="mt-3.5 overflow-hidden rounded-2xl border border-emerald-500/35 bg-gradient-to-br from-emerald-500/12 via-emerald-500/6 to-black/30">
                            <div className="flex items-center justify-between gap-2 border-b border-dashed border-emerald-500/30 px-3.5 py-2.5">
                              <div className="flex items-center gap-2">
                                <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300">
                                  <Receipt className="h-3.5 w-3.5" />
                                </div>
                                <div>
                                  <div className="font-mono text-xs font-bold text-white">
                                    {placedOrderData.id}
                                  </div>
                                  <div className="text-[11px] text-emerald-200/80">
                                    {placedOrderData.restaurant_name}
                                  </div>
                                </div>
                              </div>
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/20 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-200">
                                <CheckCircle2 className="h-3 w-3" />
                                {placedOrderData.status}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-xs text-zinc-200">
                              <span className="text-[11px] text-zinc-300">
                                {placedOrderData.items.map((i) => `${i.quantity}x ${i.name}`).join(', ')}
                              </span>
                              <div className="flex items-center gap-2 font-mono">
                                <span className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] text-emerald-300">
                                  ~{placedOrderData.estimated_eta_minutes}m ETA
                                </span>
                                <span className="font-bold text-white">₹{placedOrderData.total}</span>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Assistant message footer actions */}
                        {!isUser && !m.streaming && m.content && (
                          <div className="mt-2.5 flex items-center justify-between border-t border-white/[0.06] pt-2 text-[11px] text-zinc-500">
                            <span className="font-mono text-[10px]">
                              {activeModelLabel ? `Genie · ${activeModelLabel}` : 'Genie MCP'}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                onClick={() => speakText(m.content)}
                                title="Read aloud"
                                className="rounded-md p-1 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-200"
                              >
                                <Volume2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                onClick={() => handleCopy(m.id, m.content)}
                                title="Copy reply"
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-200"
                              >
                                {copiedId === m.id ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-400" />
                                    <span className="text-emerald-400">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {isUser && (
                      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/[0.06] text-zinc-200">
                        <UserIcon className="h-4 w-4" />
                      </div>
                    )}
                  </div>
                );
              })
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Centered Floating Composer Dock */}
      <div className="shrink-0 border-t border-white/[0.07] bg-[#09090D]/85 px-4 pt-3 pb-3.5 backdrop-blur-xl sm:px-6">
        <div className="mx-auto max-w-3xl">
          {/* Interactive Inline Order Preview Card */}
          {awaitingConfirm && (
            <div className="animate-fade-up mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/35 bg-gradient-to-r from-emerald-500/14 via-emerald-500/7 to-transparent px-4 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  <span>
                    Ready · {previewData.restaurant_name || cart?.restaurant_name} ·{' '}
                    <span className="font-mono">₹{previewData.total ?? cart?.total}</span>
                  </span>
                  {(previewData.estimated_eta_minutes ?? cart?.estimated_eta_minutes) && (
                    <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] text-zinc-200">
                      ~{previewData.estimated_eta_minutes ?? cart?.estimated_eta_minutes}m
                    </span>
                  )}
                </div>
                {previewData.requires_high_value_confirmation && (
                  <div className="mt-0.5 text-[11px] text-rose-300">
                    High-value order (&gt; ₹2,000) — explicit confirmation required.
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => sendMessage('Yes, please place the order')}
                  disabled={busy}
                  className="ripple-btn inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-zinc-950 shadow-[0_4px_14px_rgba(16,185,129,0.35)] transition hover:bg-emerald-400 disabled:opacity-40"
                >
                  <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                  Confirm & Place Order
                </button>
                <button
                  onClick={() => sendMessage('No, change my cart')}
                  disabled={busy}
                  className="rounded-xl border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.08] disabled:opacity-40"
                >
                  Modify Cart
                </button>
              </div>
            </div>
          )}

          {/* Quick Prompts Carousel */}
          <div className="no-scrollbar mb-2.5 flex gap-1.5 overflow-x-auto pb-0.5">
            {QUICK_CHIPS.map((chip) => (
              <button
                key={chip}
                onClick={() => sendMessage(chip)}
                disabled={busy}
                className="shrink-0 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-200 disabled:opacity-40"
              >
                {chip}
              </button>
            ))}
          </div>

          {/* Floating Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="flex items-center gap-2 rounded-2xl border border-white/[0.1] bg-white/[0.04] p-1.5 shadow-[0_8px_30px_rgba(0,0,0,0.3)] focus-within:border-orange-500/60 focus-within:ring-2 focus-within:ring-orange-500/15"
          >
            <button
              type="button"
              onClick={toggleVoiceInput}
              title="Voice Order (Speech-to-Text)"
              className={`rounded-xl p-2.5 transition ${
                listening
                  ? 'animate-pulse bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/50'
                  : 'text-zinc-400 hover:bg-white/[0.06] hover:text-orange-300'
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !ttsEnabled;
                setTtsEnabled(next);
                if (!next && 'speechSynthesis' in window) window.speechSynthesis.cancel();
              }}
              title="Toggle Voice Output (Read replies aloud)"
              className={`rounded-xl p-2.5 transition ${
                ttsEnabled
                  ? 'bg-orange-500/20 text-orange-300 ring-1 ring-orange-500/40'
                  : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
              }`}
            >
              {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                user
                  ? `Craving something in ${user.city}? Ask in English or Hinglish...`
                  : 'Sign in first to chat with Genie...'
              }
              className="flex-1 bg-transparent px-2 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
            />

            {busy ? (
              <button
                type="button"
                onClick={handleStop}
                className="flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="ripple-btn flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 shadow-[0_4px_16px_rgba(249,115,22,0.3)] transition hover:brightness-110 disabled:opacity-35"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};
