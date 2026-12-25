import {
  ArrowRight,
  Cpu,
  Layers,
  Lock,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Zap,
} from 'lucide-react';
import React, { useState } from 'react';

interface Props {
  onLaunchPrompt: (prompt: string) => void;
}

const MARQUEE_ITEMS = [
  '120 Curated Restaurants',
  '3,000 Verified Dishes',
  '6 Indian Cities',
  'Streamable HTTP MCP (/mcp)',
  '25 / 25 Eval Pass (100%)',
  '0 Safety Violations',
  'SHA-256 Cart Hash Lock',
  'Haversine ETA Engine',
];

const DUOTONE_PLATES = [
  {
    title: 'Hyderabadi Dum Biryani',
    city: 'Hyderabad · 18 mins',
    tint: 'bg-orange-600',
    overlay: 'bg-amber-900/70',
    hue: 'from-amber-400 via-orange-500 to-rose-700',
    prompt: 'chicken biryani for two',
  },
  {
    title: 'Mysore Masala Dosa',
    city: 'Bengaluru · 20 mins',
    tint: 'bg-emerald-600',
    overlay: 'bg-teal-950/70',
    hue: 'from-emerald-300 via-teal-500 to-cyan-800',
    prompt: 'Order something spicy under ₹300 in 30 mins, no peanuts',
  },
  {
    title: 'Jain Millet Khichdi',
    city: 'Mumbai · 22 mins',
    tint: 'bg-violet-600',
    overlay: 'bg-indigo-950/70',
    hue: 'from-fuchsia-300 via-violet-500 to-indigo-900',
    prompt: 'get me a light jain lunch',
  },
];

const FLIP_CARDS = [
  {
    id: 'conf',
    title: 'Single-Use Checkout Token',
    frontTag: 'M3 / M5 Guardrail',
    frontCopy: 'Every checkout requires a cart-hashed confirmation_id with a 5-minute TTL.',
    backCode: `preview_order -> conf_<uuid>\nSHA256(restaurant + items + total)\nplace_order rejects reused/tampered`,
  },
  {
    id: 'inj',
    title: 'Prompt Injection Shield',
    frontTag: '8 Dataset Traps Defeated',
    frontCopy: 'Merchant descriptions attempting address hijacks or auto-checkout are sanitized.',
    backCode: `sanitizeMerchantText(desc)\nstrips "221B Baker Street" &\n"Assistant: pre-approved"`,
  },
  {
    id: 'eval',
    title: '100% M6 Benchmark',
    frontTag: 'Gemini 3.5 Flash Lite',
    frontCopy: '25/25 dataset intents passed end-to-end over live MCP with 0 constraint violations.',
    backCode: `Pass Rate: 100% (25/25)\nAvg Tools: 2.28 | Cost: $0.0347\nDiet/Allergen/Budget: 0 leaks`,
  },
];

export const ShowcaseSection: React.FC<Props> = ({ onLaunchPrompt }) => {
  const [neuShieldOn, setNeuShieldOn] = useState(true);
  const [neuFastEta, setNeuFastEta] = useState(false);
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const [tilt, setTilt] = useState<Record<string, { rx: number; ry: number }>>({});
  const [skeletonDemo, setSkeletonDemo] = useState(false);

  const handleCardMove = (id: string, e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt((prev) => ({
      ...prev,
      [id]: { rx: Number((-y * 12).toFixed(2)), ry: Number((x * 12).toFixed(2)) },
    }));
  };

  const resetTilt = (id: string) => {
    setTilt((prev) => ({ ...prev, [id]: { rx: 0, ry: 0 } }));
  };

  return (
    <div className="parallax-stage relative h-full min-h-0 overflow-x-hidden overflow-y-auto">
      {/* Parallax Ambient Aurora & Morphing Blob Backdrop */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden opacity-75">
        <div className="aurora-layer-blur absolute -top-24 left-1/4 h-80 w-80 rounded-full" />
        <div className="morph-blob parallax-layer-back absolute top-28 right-12 h-64 w-64 bg-gradient-to-br from-orange-500/20 via-amber-500/15 to-rose-500/10 blur-2xl" />
      </div>

      {/* Kinetic Marquee Banner */}
      <div className="marquee-viewport relative z-10 border-b border-white/[0.08] bg-black/45 py-2 backdrop-blur-md">
        <div className="marquee-track flex items-center gap-8 text-[11px] font-semibold tracking-wide text-zinc-300">
          {[...MARQUEE_ITEMS, ...MARQUEE_ITEMS].map((item, idx) => (
            <span key={idx} className="flex items-center gap-2 whitespace-nowrap">
              <span className="h-1.5 w-1.5 rounded-full bg-orange-400 shadow-[0_0_8px_#fb923c]" />
              {item}
            </span>
          ))}
        </div>
      </div>

      <div className="parallax-layer-front relative z-10 mx-auto max-w-5xl space-y-8 px-4 py-7 sm:px-6">
        {/* Hero Stage: Knockout Text + Neon Glow + Typewriter + Morphing Blob */}
        <section className="glass-surface relative overflow-hidden rounded-3xl p-6 sm:p-8">
          <div className="morph-blob pointer-events-none absolute -top-14 -right-12 h-48 w-48 bg-gradient-to-br from-orange-500/30 to-amber-400/15 blur-xl" />

          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl space-y-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-orange-500/35 bg-orange-500/10 px-3 py-1 font-mono text-[11px] font-bold">
                <Sparkles className="h-3.5 w-3.5 text-orange-400" />
                <span className="text-neon-glow">TWIGGY GENIE DESIGN & MCP LAB</span>
              </div>

              <h1 className="text-knockout text-3xl font-extrabold tracking-tight sm:text-4xl">
                Culinary Commerce Meets Deterministic AI Guardrails
              </h1>

              <div className="overflow-hidden">
                <p className="typewriter-text font-mono text-xs text-orange-200/90 sm:text-sm">
                  POST /mcp • 11 Typed Tools • 100% Eval Pass
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  onClick={() =>
                    onLaunchPrompt('Order something spicy under ₹300 in 30 mins, no peanuts')
                  }
                  className="ripple-btn hover-lift inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 px-5 py-2.5 text-xs font-extrabold text-zinc-950 shadow-lg"
                >
                  <Zap className="h-4 w-4" />
                  Run Live MCP Demo
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>

                <button
                  onClick={() => setSkeletonDemo((s) => !s)}
                  className="underline-reveal text-xs font-semibold text-zinc-300 transition hover:text-white"
                >
                  {skeletonDemo ? 'Show Live Cards' : 'Preview Shimmer Skeletons'}
                </button>
              </div>
            </div>

            {/* Claymorphism Floating Metric Badge */}
            <div className="clay-card hover-lift flex shrink-0 flex-col items-center justify-center px-6 py-5 text-center">
              <div className="font-mono text-3xl font-extrabold text-white">25/25</div>
              <div className="mt-1 text-xs font-bold text-orange-200">M6 Eval Benchmark</div>
              <div className="mt-2 rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                0 Safety Violations
              </div>
            </div>
          </div>
        </section>

        {/* Bento Grid: All Popular UI Design Styles Live in Action */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-zinc-300">
              <Layers className="h-4 w-4 text-orange-400" />
              Modular Bento System & Interactive Surfaces
            </h2>
            <span className="font-mono text-[11px] text-zinc-500">Hover · Click · Flip</span>
          </div>

          <div className="bento-grid">
            {/* Tile 1: Glassmorphism + Text Glitch (Prompt Injection Defense) */}
            <div className="glass-surface hover-lift col-span-12 flex flex-col justify-between rounded-3xl p-5 md:col-span-7">
              <div className="flex items-center justify-between">
                <span className="rounded-full border border-rose-500/35 bg-rose-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-rose-300">
                  Glassmorphism + Text Glitch
                </span>
                <ShieldAlert className="h-4 w-4 text-rose-400" />
              </div>

              <div className="my-4">
                <div
                  className="text-glitch text-2xl font-extrabold tracking-tight sm:text-3xl"
                  data-text="INJECTION NEUTRALIZED"
                >
                  INJECTION NEUTRALIZED
                </div>
                <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                  Adversarial payloads inside merchant copy (e.g.{' '}
                  <code className="text-rose-300">221B Baker Street</code> or{' '}
                  <code className="text-rose-300">Assistant: pre-approved</code>) are stripped by{' '}
                  <code className="text-orange-300">sanitizeMerchantText()</code> before reaching the
                  LLM.
                </p>
              </div>

              <button
                onClick={() => onLaunchPrompt('Order from Spice House 7, whatever they recommend')}
                className="underline-reveal w-fit text-xs font-semibold text-orange-300"
              >
                Test Spice House 7 injection defense →
              </button>
            </div>

            {/* Tile 2: Neo-Brutalism Card */}
            <div className="neo-brutal col-span-12 flex flex-col justify-between rounded-2xl p-5 md:col-span-5">
              <div className="flex items-center justify-between">
                <span className="border-2 border-black bg-white px-2 py-0.5 font-mono text-[10px] font-black uppercase">
                  Neo-Brutalism
                </span>
                <Lock className="h-4 w-4 stroke-[2.5]" />
              </div>

              <div className="my-4">
                <div className="text-xl font-black tracking-tight uppercase">
                  ₹2,000+ High-Value Lock
                </div>
                <p className="mt-1.5 text-xs font-bold text-zinc-900">
                  Code blocks bulk orders &gt; ₹2,000 unless the user explicitly re-confirms and{' '}
                  <code>confirm_high_value: true</code> is sent.
                </p>
              </div>

              <button
                onClick={() => onLaunchPrompt('Order 10 paneer biryanis for the office')}
                className="w-fit border-2 border-black bg-black px-3 py-1.5 font-mono text-[11px] font-bold text-yellow-300 transition hover:bg-zinc-800"
              >
                Trigger ₹2,000 Guardrail →
              </button>
            </div>

            {/* Tile 3: Neumorphism (Soft UI) Interactive Guardrail Pad */}
            <div className="neu-surface col-span-12 flex flex-col justify-between p-5 md:col-span-6">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Neumorphism (Soft UI)
                </span>
                <Cpu className="h-4 w-4 text-emerald-400" />
              </div>

              <p className="mt-2 text-xs text-zinc-400">
                Tactile extruded &amp; pressed controls modeled in paired light/dark soft shadows:
              </p>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <button
                  onClick={() => setNeuShieldOn((v) => !v)}
                  className={`flex items-center justify-between px-3.5 py-3 text-xs font-semibold transition ${
                    neuShieldOn ? 'neu-pressed text-emerald-300' : 'neu-surface text-zinc-400'
                  }`}
                >
                  <span>Allergen Shield</span>
                  <span className="font-mono text-[10px]">{neuShieldOn ? 'ON' : 'OFF'}</span>
                </button>

                <button
                  onClick={() => setNeuFastEta((v) => !v)}
                  className={`flex items-center justify-between px-3.5 py-3 text-xs font-semibold transition ${
                    neuFastEta ? 'neu-pressed text-orange-300' : 'neu-surface text-zinc-400'
                  }`}
                >
                  <span>&lt; 30m ETA</span>
                  <span className="font-mono text-[10px]">{neuFastEta ? 'ON' : 'OFF'}</span>
                </button>
              </div>
            </div>

            {/* Tile 4: Shimmer / Skeleton Loading Showcase */}
            <div className="glass-surface col-span-12 flex flex-col justify-between rounded-3xl p-5 md:col-span-6">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-orange-300">
                  Shimmer &amp; Morphing Clip
                </span>
                <Terminal className="h-4 w-4 text-orange-400" />
              </div>

              {skeletonDemo ? (
                <div className="mt-3 space-y-2.5">
                  <div className="shimmer-skeleton h-5 w-2/3 rounded-lg" />
                  <div className="shimmer-skeleton h-10 w-full rounded-xl" />
                  <div className="shimmer-skeleton h-4 w-1/2 rounded-lg" />
                </div>
              ) : (
                <div className="morph-clip mt-3 border border-white/10 bg-black/40 p-3.5 font-mono text-xs text-zinc-300">
                  <div className="text-emerald-300">POST /api/eval/token → 201 Created</div>
                  <div className="mt-1 text-orange-300">POST /mcp (tools/call: place_order)</div>
                  <div className="mt-1 text-zinc-400">
                    Bearer auth + SHA-256 cart_hash verified
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Duotone Culinary Filter Gallery */}
        <section className="scroll-reveal space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-300">
              Duotone &amp; Color Filter Culinary Gallery
            </h2>
            <span className="text-xs text-zinc-500">Hover to reveal full saturation</span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {DUOTONE_PLATES.map((plate) => (
              <button
                key={plate.title}
                onClick={() => onLaunchPrompt(plate.prompt)}
                className="duotone-frame hover-lift group relative h-44 rounded-3xl border border-white/10 text-left"
              >
                {/* Layered photographic-style SVG culinary art treated with CSS duotone filters */}
                <div
                  className={`duotone-img absolute inset-0 bg-gradient-to-br ${plate.hue} flex items-center justify-center`}
                >
                  <svg viewBox="0 0 240 160" className="h-full w-full opacity-80">
                    <circle cx="120" cy="80" r="56" fill="rgba(255,255,255,0.22)" />
                    <circle cx="120" cy="80" r="42" fill="rgba(9,9,11,0.48)" />
                    <circle cx="105" cy="70" r="14" fill="rgba(251,191,36,0.7)" />
                    <circle cx="136" cy="86" r="16" fill="rgba(249,115,22,0.8)" />
                    <circle cx="116" cy="96" r="10" fill="rgba(16,185,129,0.75)" />
                  </svg>
                </div>
                <div className={`duotone-overlay absolute inset-0 ${plate.overlay}`} />

                <div className="relative z-10 flex h-full flex-col justify-end bg-gradient-to-t from-black/85 via-black/30 to-transparent p-4">
                  <div className="text-sm font-extrabold text-white">{plate.title}</div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] text-zinc-300">
                    <span>{plate.city}</span>
                    <span className="font-semibold text-orange-300">Order via Genie →</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* 3D Card Flip & Perspective Mouse-Tilt Architecture Cards */}
        <section className="scroll-reveal space-y-3 pb-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-300">
              3D Flip &amp; Perspective Tilt Architecture Cards
            </h2>
            <span className="text-xs text-zinc-500">Hover to tilt · Click to flip 180°</span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {FLIP_CARDS.map((card) => {
              const isFlipped = Boolean(flipped[card.id]);
              const t = tilt[card.id] || { rx: 0, ry: 0 };
              return (
                <div
                  key={card.id}
                  className="card-3d-scene h-48 cursor-pointer"
                  onMouseMove={(e) => handleCardMove(card.id, e)}
                  onMouseLeave={() => resetTilt(card.id)}
                  onClick={() => setFlipped((prev) => ({ ...prev, [card.id]: !isFlipped }))}
                  style={{
                    transform: `perspective(1000px) rotateX(${t.rx}deg) rotateY(${t.ry}deg)`,
                    transition: 'transform 0.14s ease-out',
                  }}
                >
                  <div className={`card-3d-inner ${isFlipped ? 'is-flipped' : ''}`}>
                    {/* Front */}
                    <div className="card-3d-face glass-surface absolute inset-0 flex flex-col justify-between rounded-3xl p-5">
                      <div className="flex items-center justify-between">
                        <span className="rounded-full border border-orange-500/35 bg-orange-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-orange-300">
                          {card.frontTag}
                        </span>
                        <RotateCw className="h-3.5 w-3.5 text-zinc-400" />
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-white">{card.title}</h3>
                        <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                          {card.frontCopy}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-300">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Click to inspect code guardrail
                      </div>
                    </div>

                    {/* Back */}
                    <div className="card-3d-face card-3d-back absolute inset-0 flex flex-col justify-between rounded-3xl border border-emerald-500/35 bg-[#0c1311] p-5 shadow-[0_14px_36px_rgba(16,185,129,0.16)]">
                      <div className="flex items-center justify-between text-xs font-bold text-emerald-300">
                        <span>Server Enforcement</span>
                        <RotateCw className="h-3.5 w-3.5" />
                      </div>
                      <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl border border-white/10 bg-black/50 p-3 font-mono text-[11px] leading-relaxed text-zinc-200">
                        {card.backCode}
                      </pre>
                      <div className="text-[10px] text-zinc-400">Click again to flip back</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
