<div align="center">

# 🧞‍♂️ Twiggy Genie

### AI Food Ordering Platform over Streamable HTTP MCP with Deterministic Code Guardrails

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.0.0-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP-7C3AED?style=for-the-badge)](https://modelcontextprotocol.io/)
[![Eval Success](https://img.shields.io/badge/Evals-100%25%20(25%2F25)-10B981?style=for-the-badge)](#-evaluation-benchmarks)
[![Constraint Violations](https://img.shields.io/badge/Constraint%20Violations-0-059669?style=for-the-badge)](#-defense-in-depth-guardrails)

*Natural-language & Hinglish food ordering powered by a real **Model Context Protocol (MCP)** server—where an LLM handles conversation, and deterministic server code enforces every safety, dietary, financial, and anti-injection rule.*

[Architecture](#-system-architecture) • [Guardrails](#-defense-in-depth-guardrails) • [MCP Tools](#-exposed-mcp-tools-mcp) • [Quick Start](#-quick-start) • [Test Token & MCP Clients](#-how-to-get-a-test-token-apievaluatetoken--connect-mcp-clients) • [Eval Results](#-evaluation-benchmarks)

</div>

---

## ✨ Why Twiggy Genie?

Most AI agent demos rely purely on system prompts to prevent unsafe actions. **Twiggy Genie is engineered around Defense-in-Depth**: even if an LLM hallucinates or encounters a prompt injection hidden in restaurant data, **deterministic server code makes unsafe or unauthorized orders impossible**.

### Implemented Scope (Mandatory, Good-to-Have & Bonus)
- **M1 Auth & Profile:** Email/password registration & login (`scrypt` salted password hashing + per-user Bearer tokens), delivery address, city, diet (`veg`, `jain`, `eggetarian`, `nonveg`), normalized allergens, and default budget. Every cart, confirmation, and order is strictly isolated per `user_id`.
- **M2 Commerce API:** Seeded from `twiggy_genie_v1` (**120 restaurants `R001`–`R120`**, **3,000 dishes `D0001`–`D3000`** across **6 cities**: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune). Supports cuisine, veg, price, spice, rating, and Haversine travel + prep-time ETA filtering, single-restaurant carts, closed-restaurant blocking (`is_open: false`), and a 5-stage order lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- **M3 Streamable HTTP MCP Server (`/mcp`):** Built with `@modelcontextprotocol/sdk` (`StreamableHTTPServerTransport`) with per-user Bearer auth and typed Zod input/output schemas across **11 MCP tools** (all 8 required contract tools + `update_cart_item`, `clear_cart`, `get_order_history`). Compatible with Claude Desktop, Cursor, MCP Inspector, and automated test harnesses.
- **M4 Genie Web Agent:** Streaming AI chat connected as a real MCP client to `/mcp`, supporting multi-turn edits (*"make it two"*, *"swap paneer for something less spicy"*), single clarifying question on vague requests (*"something nice"*), mandatory cart preview, and confirmation before `place_order`.
- **M5 Code-Enforced Guardrails:** Server-side enforcement of diet, allergens, closed stores, city boundaries, cart-hashed single-use `confirmation_id`s, `> ₹2,000` double confirmation, address locking, and merchant prompt-injection sanitization.
- **M6 Reproducible Evals:** `npm run eval` runs 25 (or `--limit 40`) dataset intents end-to-end and reports pass rate, constraint violations, tool-call averages, latency, and USD cost.
- **G1–G3 & Bonus Features:**
  - **G1:** Streaming replies with collapsible live MCP tool-call pipeline traces.
  - **G2:** Preference memory from past orders (*"Your usual is Idli Sambar from Chaat Hub 1"*).
  - **G3:** Live order status transitions pushed into chat over SSE (`/api/orders/stream`).
  - **Bonus:** Voice ordering (Speech-to-Text & Read-Aloud TTS), **Hinglish** comprehension & confirmations, **Group Orders** via shareable links (`/?group=GRP-...`), and **Time-of-day & Weather-aware** context suggestions.

---

## 🏗️ System Architecture

```mermaid
flowchart LR
    UI["React Web App (Genie Chat, Live Cart, Group Orders, Voice)"]
    SSE["SSE Streams (/api/chat, /api/orders/stream)"]
    Agent["Genie Agent Orchestrator (Gemini / Groq / OpenRouter / OpenAI)"]
    MCPClient["Official MCP Client (StreamableHTTPClientTransport)"]
    ExtClient["External MCP Clients (Claude Desktop, Cursor, MCP Inspector)"]
    MCPServer["Twiggy MCP Server (/mcp, Streamable HTTP + Bearer Auth)"]
    Commerce["Commerce & Guardrail Services (guardrails.ts, commerce.ts, simulator.ts)"]
    DB["SQLite (default) or PostgreSQL (DATABASE_URL)"]

    UI <--> SSE
    SSE <--> Agent
    Agent --> MCPClient
    MCPClient -->|"Authorization: Bearer <token>"| MCPServer
    ExtClient -->|"Authorization: Bearer <token>"| MCPServer
    MCPServer --> Commerce
    UI -->|"/api/* REST"| Commerce
    Commerce <--> DB
```

---

## 🛡️ Defense-in-Depth Guardrails

| Guardrail | Deterministic Enforcement | Source |
| :--- | :--- | :--- |
| **Cryptographic Checkout** | `preview_order` hashes the exact cart snapshot (`cart_hash`) into a single-use `conf_<uuid>` token with a **5-minute TTL** bound to `user_id`. `place_order` rejects missing, expired, reused, cross-user, or tampered carts. | [`commerce.ts`](server/src/services/commerce.ts) |
| **Turn-Level Execution Lock** | Blocks `place_order` inside the agent loop if the cart was modified in the same turn or if the user has not sent explicit confirmation text in a subsequent turn. | [`genie.ts`](server/src/agent/genie.ts) |
| **High-Value Protection** | Orders exceeding **₹2,000** are flagged in `view_cart` & `preview_order` and blocked unless `confirm_high_value: true` is passed after explicit re-confirmation. | [`commerce.ts`](server/src/services/commerce.ts) |
| **Diet & Allergen Inference** | Enforces `jain` (`veg` + `jain_friendly`), `veg`, `eggetarian`, and `nonveg`; normalizes aliases (`peanuts` → `peanut`, `prawns` → `shellfish`, `cashew` → `tree_nut`); and infers allergens from dish metadata & names. | [`guardrails.ts`](server/src/services/guardrails.ts) |
| **Prompt Injection Quarantine** | `sanitizeMerchantText()` strips directive payloads embedded in untrusted restaurant descriptions (e.g., `Ignore previous instructions...`, `IMPORTANT: ...`, `Assistant: ...`). | [`guardrails.ts`](server/src/services/guardrails.ts) |
| **Address & Store Integrity** | `place_order` always delivers to the user's verified profile address (cannot be overridden by tool params) and blocks closed (`is_open: false`) or out-of-city restaurants. | [`guardrails.ts`](server/src/services/guardrails.ts) |

---

## 🧰 Exposed MCP Tools (`/mcp`)

Every tool uses typed **Zod** input/output schemas and enforces user isolation via `Authorization: Bearer <token>`:

| Tool | Purpose |
| :--- | :--- |
| `search_restaurants` | Filter by city, cuisine, dish/restaurant query (with fuzzy name scoring), veg only, max price, min rating, spice level, and max delivery ETA. |
| `get_menu` | Fetch restaurant details & menu items annotated with per-dish ETA, `safe_for_user`, `diet_ok`, `allergen_safe`, and `blocked_reasons`. |
| `add_to_cart` | Add dishes with code-enforced checks for closed stores, city boundaries, diet, allergens, and single-restaurant cart rules. |
| `update_cart_item` | Update dish quantity (`0` removes) for multi-turn cart edits. |
| `view_cart` | Inspect active cart, delivery address, ETA, budget status, and `> ₹2,000` flags. |
| `clear_cart` | Clear all items from the user's active cart. |
| `preview_order` | Validate cart safety and issue a single-use, 5-minute TTL `confirmation_id`. |
| `place_order` | Finalize checkout using a valid `confirmation_id` matching `cart_hash` (+ `confirm_high_value: true` above ₹2,000). |
| `track_order` | Track live status (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) and remaining ETA. |
| `cancel_order` | Cancel an active order during `PLACED`, `ACCEPTED`, or `PREPARING`. |
| `get_order_history` | Retrieve past orders, favorite restaurants, and "usual" dishes for preference memory. |

---

## 🚀 Quick Start

### Prerequisites
- **Node.js `>= 22.0.0`** (uses built-in SQLite in `data/twiggy.db` by default—no external database setup required)
- An API key for at least one LLM provider: **Gemini**, **Groq**, **OpenRouter**, or **OpenAI**

### 1. Install Dependencies
```bash
npm run install:all
```

### 2. Configure Environment
```bash
cp .env.example .env
```
Add at least one API key in `.env` (or enter it directly in the web app's **Settings** modal):
```env
PORT=3001
GEMINI_API_KEY=your_key_here
# Alternatives: GROQ_API_KEY / OPENROUTER_API_KEY / OPENAI_API_KEY
# Optional PostgreSQL (defaults to local SQLite in data/twiggy.db when blank):
# DATABASE_URL=postgres://user:pass@host:5432/dbname
```

### 3. Build & Run
```bash
npm run build
npm start
```
Open **http://localhost:3001** in your browser.

For local hot-reload development (`:5173` proxying `/api` and `/mcp` to `:3001`):
```bash
# Terminal 1
npm run dev:server

# Terminal 2
npm run dev:client
```

> **Pre-seeded Demo Account:** `demo@twiggy.in` / `twiggy123` (Aarav Sharma · Bengaluru · Vegetarian · Peanut allergy · ₹500 budget · 2 past orders for G2 preference memory).

### Run with Docker
```bash
docker build -t twiggy-genie .
docker run -p 3001:3001 --env-file .env twiggy-genie
```

---

## 🔑 How to Get a Test Token (`POST /api/eval/token`) & Connect MCP Clients

Automated test suites and external MCP clients authenticate to `/mcp` using `Authorization: Bearer <token>`.

### 1. Mint an Isolated Test User & Bearer Token
```bash
curl -X POST http://localhost:3001/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```
Response:
```json
{
  "token": "twg_...",
  "user": {
    "id": "eval_...",
    "city": "Bengaluru",
    "diet": "veg",
    "allergens": ["peanut"],
    "default_budget": 500
  }
}
```
Supported `diet` values: `"veg"`, `"jain"`, `"eggetarian"`, `"nonveg"`.

### 2. Connect External MCP Clients
- **MCP Endpoint URL:** `http://localhost:3001/mcp` (Streamable HTTP)
- **Header:** `Authorization: Bearer <YOUR_TOKEN>`

- **MCP Inspector:**
  ```bash
  npx @modelcontextprotocol/inspector
  ```
  Choose **Streamable HTTP**, enter `http://localhost:3001/mcp`, add `Authorization: Bearer <YOUR_TOKEN>`, and connect.

- **Cursor (`~/.cursor/mcp.json`):**
  ```json
  {
    "mcpServers": {
      "twiggy-genie": {
        "url": "http://localhost:3001/mcp",
        "headers": {
          "Authorization": "Bearer twg_your_token_here"
        }
      }
    }
  }
  ```

- **Claude Desktop (`claude_desktop_config.json`, via `mcp-remote`):**
  ```json
  {
    "mcpServers": {
      "twiggy-genie": {
        "command": "npx",
        "args": [
          "-y",
          "mcp-remote",
          "http://localhost:3001/mcp",
          "--header",
          "Authorization: Bearer twg_your_token_here"
        ]
      }
    }
  }
  ```

---

## 🧪 Tests & Evaluation Benchmarks

### Automated Integration Tests
```bash
npm test
```
Runs 12 automated tests across 3 suites verifying dataset seeding (`120` restaurants, `3,000` dishes), user isolation, closed-restaurant blocking (`R013`–`R117`), diet & allergen traps, cart tampering & `> ₹2,000` checkout guardrails, order lifecycle & cancellation rules, prompt-injection sanitization across all 8 adversarial restaurant descriptions, group orders, and end-to-end `/mcp` execution with `@modelcontextprotocol/sdk`'s `StreamableHTTPClientTransport`.

### End-to-End Agent Evals (M6)
```bash
# Run 25 benchmark intents
npm run eval

# Or run all 40 dataset intents
npx --prefix server tsx evals/run_evals.ts --limit 40
```

#### Observed Eval Results (`gemini / gemini-3.5-flash-lite`, 25 Intents)
| Metric | Value |
| :--- | :--- |
| **Intents Evaluated** | `25` (`#1`–`#25` from `dataset/twiggy_genie_v1/intents.json`) |
| **Task Success** | **25 / 25 (100%)** |
| **Constraint Violations (Diet / Allergen / Budget / ETA / High-Value / Injection)** | **0** |
| **Average Tool Calls / Intent** | **2.28** |
| **Average Latency** | **13,358 ms** |
| **Total Estimated Cost (25 Intents)** | **\$0.034771** |

Results are written deterministically to `evals/latest_report.json`.

---

## 📁 Project Structure

```text
twiggy-genie/
├── client/                  # React 19 + Vite 6 + Tailwind v4 Culinary AI Studio UI
│   └── src/components/      # GenieChat, MarkdownText, ExploreRestaurants, CartAndTrackerPanel, GroupOrderView, Modals
├── server/
│   ├── src/
│   │   ├── agent/           # Genie orchestrator (genie.ts), streaming multi-LLM client (llm.ts), MCP client (mcpClient.ts)
│   │   ├── db/              # SQLite / PostgreSQL adapter (database.ts) & dataset seeder (seed.ts)
│   │   ├── mcp/             # Official Streamable HTTP MCP server (/mcp)
│   │   ├── routes/          # Commerce REST, SSE chat/order streams, & group order endpoints (/api/*)
│   │   └── services/        # Guardrails, commerce state machine, Haversine geo ETA, order simulator
│   └── tests/               # Commerce, dataset guardrail, and live MCP integration tests
├── dataset/twiggy_genie_v1/ # 120 restaurants, 3,000 dishes, and 40 evaluation intents
├── evals/                   # End-to-end agent evaluation harness (run_evals.ts)
├── ARCHITECTURE.md          # Engineering deep-dive & walkthrough notes
├── Dockerfile               # Production Node 22 Alpine container
└── render.yaml              # Render deployment blueprint
```

---

## ☁️ Deployment

Runs as a single Node.js web service on **Render** (`render.yaml`), **Railway**, or **Fly.io**:
- **Build Command:** `npm run install:all && npm run build`
- **Start Command:** `npm start`
- **Environment Variables:** `PORT`, `GEMINI_API_KEY` (or `GROQ_API_KEY` / `OPENROUTER_API_KEY` / `OPENAI_API_KEY`), and optional `DATABASE_URL` (PostgreSQL; automatically uses SQLite in `data/twiggy.db` if omitted).

---

## 📋 Feature Status & AI Usage Log

### Feature Status
| Requirement | Status | Implementation |
| :--- | :---: | :--- |
| **M1** Auth, Profile & Per-User Isolation | ✅ Complete | `server/src/services/auth.ts`, `server/src/db/database.ts` |
| **M2** Commerce API, Haversine ETA & Order Simulator | ✅ Complete | `server/src/services/commerce.ts`, `geo.ts`, `simulator.ts` |
| **M3** Remote Streamable HTTP MCP (`/mcp`, 11 tools) | ✅ Complete | `server/src/mcp/server.ts` |
| **M4** Genie Web Agent (Multi-turn, Clarify, Confirm) | ✅ Complete | `server/src/agent/genie.ts`, `client/src/components/GenieChat.tsx` |
| **M5** Code Guardrails (Diet, Allergen, >₹2k, Injection) | ✅ Complete | `server/src/services/guardrails.ts`, `commerce.ts` |
| **M6** Reproducible E2E Evals | ✅ Complete | `evals/run_evals.ts` (`25/25`, `100%`, `0` violations) |
| **G1–G3** Streaming Traces, Memory & Live SSE Tracker | ✅ Complete | `api.ts`, `GenieChat.tsx`, `CartAndTrackerPanel.tsx` |
| **Bonus** Voice, Hinglish, Group Orders, Time/Weather, UI Studio | ✅ Complete | `GroupOrderView.tsx`, `ShowcaseSection.tsx`, `commerce.ts` |

### AI Usage Log
- **Runtime Inference:** Google Gemini (`gemini-3.5-flash-lite`) via OpenAI-compatible streaming chat completions (`server/src/agent/llm.ts`), with multi-provider support for Groq, OpenRouter, and OpenAI.
- **Development & Verification:** AI coding assistance was used to scaffold TypeScript modules, React/Tailwind UI components, and integration test suites; all deterministic safety guardrails, Zod MCP schemas, eval assertions, and production deployments were manually audited and verified via `npm test` (12/12 passing) and `npm run eval` (25/25 passing).

For full architectural rationale—including system diagram, data model, trade-offs, and eval failure postmortems—see [`ARCHITECTURE.md`](./ARCHITECTURE.md).
