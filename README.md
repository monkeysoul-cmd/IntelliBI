# IntelliBI — Autonomous AI Data Analyst

IntelliBI is a full-stack AI business intelligence workstation that translates plain-English business questions into AST-validated, read-only PostgreSQL queries, runs deterministic statistical analysis over the returned rows, chooses fitting interactive visualizations, and synthesizes grounded executive narratives.

Built on an embedded PostgreSQL engine (`@electric-sql/pglite`), React 19, Express, and a 9-node stateful `StateGraph` orchestrator, IntelliBI runs completely locally out of the box with zero external database setup.

---

## Project Info

| Item | Details |
| --- | --- |
| **Application Type** | Full-stack Natural-Language Business Intelligence & Analytics Workstation |
| **Core Orchestrator** | 9-Node `StateGraph` (`src/server/graph/stateGraph.ts`) with SSE step streaming & `AbortSignal` cancellation |
| **Database Engine** | Embedded PostgreSQL via `@electric-sql/pglite` (5 relational e-commerce tables, 1,624+ seeded rows across Dec 2024 – Nov 2026, plus 4 isolated `app_*` persistence tables) |
| **LLM Integration** | Google Gemini via `@google/genai` (default `gemini-4-hydrogen`, configurable via `GEMINI_MODEL` & `LLM_PROVIDER`) |
| **Frontend Stack** | React 19, TypeScript, Vite 8, Tailwind CSS v4, Recharts, Axios, React Router v7, Lucide Icons, jsPDF |
| **Backend & Security** | Express 4, Zod, `node-sql-parser` (PostgreSQL AST), `bcryptjs`, HS256 JWT with server-side `token_version` revocation, `express-rate-limit` |
| **Containerization** | Included `Dockerfile` (`node:24-alpine`) and `docker-compose.yml` |

---

## The Problem

Non-technical stakeholders and analysts frequently hit the same four bottlenecks with business data:

1. **SQL Dependency & Rigid Dashboards**: Static BI dashboards answer pre-built questions only; any follow-up slice requires waiting on data/engineering teams to write ad-hoc SQL.
2. **Unsafe Naive Text-to-SQL Wrappers**: Forwarding LLM-generated SQL straight to a database exposes applications to stacked statements (`; DROP TABLE ...`), PostgreSQL escape/dollar-quote parser bypasses, `pg_*` / `information_schema` inspection, sequence manipulation, or internal auth table leaks.
3. **LLM Number Hallucination**: Passing raw summaries or letting an LLM invent percentages, outliers, and growth deltas produces confident but mathematically wrong executive answers.
4. **Silent Server Exhaustion & Stale Sessions**: Unbounded user queries, missing client-disconnect cancellation, permissive `trust proxy` settings, and non-revocable stateless JWTs create reliability and security gaps in shared deployments.

## How IntelliBI Solves It

1. **9-Node Stateful Verification Pipeline**: Every natural-language question passes sequentially through deterministic and AI-assisted nodes (`Query Analyzer` → `Schema Intelligence` → `SQL Generation` → `SQL Validation` → `SQL Execution` → bounded `SQL Correction` up to 2 retries → `Data Analysis` → `Visualization` → `Response Generation`), streaming live progress over Server-Sent Events (SSE).
2. **Defense-in-Depth SQL & Database Isolation**:
   - Deterministic lexical screening blocks unsafe prompts and `conversationHistory` injection attempts before SQL generation.
   - `sqlValidator.ts` strips comments (including nested `/* /* ... */ */`), blocks PostgreSQL `E'...'` / `U&'...'` / `$tag$...$tag$` bypasses, rejects recursive CTEs (`WITH RECURSIVE`), blocks dangerous functions (`pg_*`, `lo_*`, `dblink*`, `*_to_xml*`, `current_setting`, `set_config`, `nextval`/`setval`), parses the PostgreSQL AST via `node-sql-parser`, enforces `SELECT` / non-recursive `WITH ... SELECT` only, allowlists the 5 `public` analytics tables, and clamps `LIMIT` (`10–1,000` rows).
   - `executeReadOnlyAnalyticsQuery` runs inside `pg.transaction(...)` with `SET TRANSACTION READ ONLY`, `SET LOCAL ROLE analytics_reader` (an unprivileged PostgreSQL role with `REVOKE ALL` on `app_*` tables and sequences), `SET LOCAL statement_timeout` (`1,000–10,000 ms`), and mandatory `ROLLBACK`.
3. **Deterministic Math + Auto-Selected Charts**: Node 7 (`dataAnalysisAgent.ts`) computes sums, means, min/max, chronological trend deltas, and z-score (`|z| >= 2.0`) outliers mathematically from real query rows; Node 8 (`visualizationAgent.ts`) selects `kpi`, `area`, `line`, `bar`, `pie`, or `table` layouts before Node 9 writes the final summary grounded strictly in those figures.
4. **Production Hardening & Lifecycle Hygiene**: Includes `token_version` JWT revocation on `POST /api/auth/logout`, environment-gated demo mode (`ENABLE_DEMO_MODE`), explicit `TRUST_PROXY` control, route-scoped JSON body limits, report payload caps (`256 KB`, `50` reports/user), CSV formula-injection neutralization, and `AbortController` propagation when clients disconnect or cancel streams.

---

## Pros & Trade-Offs

### Pros (Strengths)

- **Zero External Database Required**: Embedded PGlite boots in seconds with deterministic relational sample data while staying SQL-compatible with standard PostgreSQL (`database/init.sql`).
- **Self-Healing Query Execution**: Node 6 automatically repairs syntax or schema typos up to 2 times using live database errors, while immediately halting on security violations without retrying.
- **Mathematically Grounded Insights**: Numbers, growth percentages, and anomaly flags come from deterministic TypeScript calculations rather than unverified LLM arithmetic.
- **Layered Security & Auditability**: AST validation, DB-level `analytics_reader` role permissions, read-only rollback transactions, and persisted `app_query_history` audit logs give full visibility into every executed or blocked query.
- **Interactive Dashboards + Multi-Format Exports**: Cohesive Light/Dark Ink interface with live SQL filters, metric/scale switchers, instant chart/table toggling, and PDF, RFC-4180 CSV, and Markdown exports.
- **Full-Stack Verification**: Ships with `tsc --noEmit` linting, Vite production builds, 40 unit/integration tests, and a 20-question SQL + security benchmark harness.

### Trade-Offs & Operational Considerations

- **Single-Process Embedded PGlite Mutex**: PGlite serializes transactions in-process; IntelliBI caps concurrent active analytics workflows (`MAX_CONCURRENT_ANALYTICS = 3`) and limits query timeouts (`1,000–10,000 ms`) to keep the server and `/api/health` responsive. High-concurrency multi-instance deployments should move persistence to an external PostgreSQL cluster.
- **API Key Required for Live NL-to-SQL**: Dashboards, Schema Explorer, Saved Reports, History, and deterministic SQL/workflow tests work without an external key, whereas live natural-language SQL generation requires a valid `GEMINI_API_KEY`.
- **Production Secrets Enforcement**: Running in production (`npm start` / `NODE_ENV=production`) intentionally refuses weak or default `JWT_SECRET` values (< 32 characters) and disables demo mode by default unless `ENABLE_DEMO_MODE=true`.

---

## Key Features & Workspace Pages

- `/` — **Executive Overview**: Live KPI cards with YoY deltas, interactive `Revenue` / `Orders` / `Avg order` trajectory with period-mean reference line, ranked territory share bars, top products ledger, recent query audit feed, and one-click preset prompts.
- `/analyst` — **AI Business Analyst**: Conversational natural-language console with live SSE multi-agent workflow trace, cancel/stop support, AST-verified SQL viewer with copy, dynamic charts/tables, feedback controls, and report saving.
- `/dashboards` — **Interactive Dashboards**: Filterable by year, region, and category with live filtered summary KPIs, multi-metric revenue trajectory, donut + share breakdown for category mix, single-scale regional comparison (`Total revenue` | `Avg order value` | `Order volume`), and product profitability/stock ledger with CSV export.
- `/data-sources` — **Data Sources**: Live PostgreSQL connection status & latency, schema column/PK metadata, foreign-key relationship graph, and 12-row read-only table previews.
- `/history` — **Query History**: Searchable audit log across `succeeded`, `blocked`, and `failed` runs with latency, SQL inspection, and one-click session reopening.
- `/reports` — **Saved Reports**: User-scoped report archive (up to 50 reports, 256 KB max payload per report) with interactive chart previews plus PDF, RFC-4180 CSV, and Markdown exports.
- `/settings` — **Workspace Settings**: Per-user `maxRows` (`10–1,000`) and `queryTimeoutMs` (`1,000–10,000`) guardrails, Light/Dark theme switcher, runtime topology view, and session sign-out.

---

## Project Structure

```text
├── server.ts                  # Express + Vite/static full-stack server, CSP/security headers, rate limiters, /api/health
├── Dockerfile                 # Multi-step Node 24 Alpine production container build
├── docker-compose.yml         # Container deployment config with healthcheck & persistent PG volume
├── .env.example               # Template environment variables with security defaults documented
├── database/init.sql          # Standalone PostgreSQL DDL reference
├── docs/                      # Architecture & REST API reference docs
├── tests/                     # SQL validator, visualization, StateGraph integration & 20-question benchmark
└── src/
    ├── App.tsx                # Auth-gated workspace router
    ├── components/            # AppShell, AuthScreen, DynamicChart, AgentPipelineTrace, SqlViewer, Primitives
    ├── context/               # AuthContext (JWT + token_version logout) and ThemeContext
    ├── pages/                 # Overview, Analyst, Dashboards, DataSources, History, Reports, Settings
    ├── services/api.ts        # Axios client & SSE stream reader
    ├── utils/formatters.ts    # Currency, number, RFC-4180 CSV, and jsPDF export helpers
    └── server/
        ├── agents/            # Query analyzer, schema, SQL gen/validator/executor, stats, viz, response
        ├── core/              # Env config, Gemini client & error handling, JWT auth & revocation
        ├── db/                # PGlite singleton, deterministic seed, analytics_reader role, schema info
        ├── graph/             # 9-node StateGraph workflow orchestrator
        └── routes/            # /api/auth, /api/dashboard, /api/analytics, /api/database, /api/reports
```

---

## Configuration

Copy `.env.example` to `.env` and configure your values:

```env
NODE_ENV="development"
PORT="3000"

# Required for live AI analytics queries
GEMINI_API_KEY="MY_GEMINI_API_KEY"
LLM_PROVIDER="gemini"
GEMINI_MODEL="gemini-4-hydrogen"

# Required in production: use a cryptographically random 32+ character secret
JWT_SECRET="change-this-in-production"
# Disabled by default when NODE_ENV=production unless explicitly "true"
ENABLE_DEMO_MODE="false"
# Set to hop count (e.g. "1") when deployed behind a trusted reverse proxy
TRUST_PROXY="false"

# Execution guardrails
MAX_QUERY_ROWS="250"
QUERY_TIMEOUT_MS="5000"

# Embedded PostgreSQL storage directory (or "memory://" for ephemeral runs)
PGLITE_DATA_DIR="./.intellibi-pgdata"
```

---

## Getting Started

### Local Development

```bash
npm install
npm run dev
```

In development mode, the server binds to `127.0.0.1:3000` (override with `HOST` or `PORT`), initializes and seeds `.intellibi-pgdata/`, and enables the demo workspace (`demo@intellibi.ai` / `DemoPass123!`) alongside user registration.

### Production Mode

```bash
# Set a 32+ character JWT_SECRET in your environment or .env first
npm run build
npm start
```

`npm start` launches `node server.ts --production`, serving the built `dist/` bundle with production `Content-Security-Policy` headers, `Cache-Control: no-cache` on HTML entrypoints, and demo mode disabled unless `ENABLE_DEMO_MODE=true`.

### Docker Compose

```bash
JWT_SECRET="replace-with-32-plus-char-random-secret" GEMINI_API_KEY="your-key" docker compose up --build
```

---

## Scripts, Testing & Evaluation

```bash
# TypeScript type checking
npm run lint

# Vite production bundle
npm run build

# Unit & embedded PostgreSQL integration tests (40 test cases)
npm test

# Offline 20-question SQL verification & unsafe SQL security suite
npm run eval:benchmark

# Full live end-to-end LLM benchmark (requires valid GEMINI_API_KEY)
npm run eval:benchmark -- --live
```

## Documentation

- [System & Multi-Agent Architecture](docs/architecture.md)
- [REST API Contract](docs/api.md)
