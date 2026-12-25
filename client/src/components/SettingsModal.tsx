import { KeyRound, Trash2, X } from 'lucide-react';
import React, { useState } from 'react';
import { getLlmOverride, saveLlmOverride } from '../api';

interface Props {
  open: boolean;
  onClose: () => void;
  serverLlmStatus: { configured: boolean; provider: string | null; model: string | null };
  onUpdated: () => void;
}

export const SettingsModal: React.FC<Props> = ({ open, onClose, serverLlmStatus, onUpdated }) => {
  const saved = getLlmOverride();
  const [provider, setProvider] = useState(saved?.provider || 'gemini');
  const [apiKey, setApiKey] = useState(saved?.apiKey || '');
  const [model, setModel] = useState(saved?.model || '');

  if (!open) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    saveLlmOverride(apiKey.trim() ? { provider, apiKey: apiKey.trim(), model: model.trim() } : null);
    onUpdated();
    onClose();
  };

  const handleClear = () => {
    setApiKey('');
    setModel('');
    saveLlmOverride(null);
    onUpdated();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
      <div className="glass-surface animate-fade-up w-full max-w-md overflow-hidden rounded-3xl border border-white/[0.1] shadow-[0_24px_80px_rgba(0,0,0,0.65)]">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-500/15 text-orange-400">
              <KeyRound className="h-4 w-4" />
            </div>
            <h2 className="font-bold text-white">Genie LLM Settings</h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl p-1.5 text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4 p-5">
          <div className="rounded-2xl border border-white/[0.08] bg-black/35 p-3.5 text-xs">
            <div className="font-semibold text-zinc-200">Server .env LLM Status</div>
            <div className="mt-1 text-zinc-400">
              {serverLlmStatus.configured
                ? `Connected: ${serverLlmStatus.provider} (${serverLlmStatus.model})`
                : 'No key set in server .env yet — paste a key below or add GEMINI_API_KEY / GROQ_API_KEY to .env'}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-zinc-400">Provider</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#121217] px-3 py-2 text-sm text-zinc-100 focus:border-orange-500/60 focus:outline-none"
            >
              <option value="gemini">Google Gemini (gemini-3.5-flash-lite)</option>
              <option value="groq">Groq (llama-3.3-70b-versatile)</option>
              <option value="openrouter">OpenRouter (google/gemini-2.0-flash-001)</option>
              <option value="openai">OpenAI (gpt-4o-mini)</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs text-zinc-400">API Key (optional browser override)</label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Paste API key if not set in .env"
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-zinc-100 focus:border-orange-500/60 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-zinc-400">Model Override (optional)</label>
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="Leave blank for provider default"
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 font-mono text-sm text-zinc-100 focus:border-orange-500/60 focus:outline-none"
            />
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              className="flex-1 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-4 py-2.5 text-sm font-bold text-zinc-950 transition hover:brightness-110"
            >
              Save Override
            </button>
            {saved && (
              <button
                type="button"
                onClick={handleClear}
                className="flex items-center gap-1 rounded-xl border border-white/10 px-3 py-2 text-xs text-zinc-300 transition hover:bg-white/[0.06]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
