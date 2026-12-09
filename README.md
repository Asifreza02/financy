# Financy — Personal Cashflow & Budget Guardrails

Financy is a full-stack **MERN** (`MongoDB`, `Express.js`, `React.js`, `Node.js`) personal finance application designed to help individuals and freelancers track multi-wallet cashflow, spot recurring commitments, and enforce monthly category budgets before overspending occurs.

---

## Key Features & Workflows

- **Secure Dual-Token Authentication**: Register, sign in, and stay signed in via short-lived in-memory JWT access tokens (`15m`) paired with rotating `HttpOnly` refresh cookies (`7d`) and reuse-detection family revocation.
- **Multi-Wallet Accounts**: Create checking, savings, cash, or credit wallets, archive inactive wallets, and protect historical ledgers from accidental deletion.
- **ACID Transaction Ledger**: Create, edit, delete, search, filter, paginate, and export CSV transactions. Every write executes inside a MongoDB `ClientSession` transaction so `Account.balanceCents` stays strictly synchronized with the ledger.
- **Integer Minor-Unit Precision**: All amounts are stored in integer minor units (`amountCents`) to eliminate IEEE-754 floating-point drift.
- **Monthly Category Budget Guardrails**: Configure monthly expense limits per category (`YYYY-MM`) with automated status tiers (`HEALTHY < 80%`, `WARNING 80–99%`, `EXCEEDED >= 100%`).
- **Analytics Dashboard**: Monthly KPIs, net savings rate, 6-month income-vs-expense trend chart, and category expense breakdown powered by MongoDB Aggregation Pipelines.

---

## Technology Stack

- **Frontend**: React 18, Vite, React Router, TanStack Query, Axios (single-flight 401 refresh queue), React Hook Form + Zod, Tailwind CSS, Recharts, Lucide Icons.
- **Backend**: Node.js 22, Express.js, Mongoose ODM, Zod strict validation, Pino structured logging, Helmet, CORS, Express Rate Limit, bcryptjs, jsonwebtoken.
- **Database**: MongoDB 7+ (Replica Set `rs0` / MongoDB Atlas) with compound indexes and ACID multi-document transactions.
- **Testing & CI**: Vitest, Supertest, `mongodb-memory-server` (`MongoMemoryReplSet`), React Testing Library, ESLint, GitHub Actions.

---

## Application Architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the complete system topology, ER schema, compound indexing strategy, dual-token refresh sequence diagram, and standardized API error contract.

---

## Setup & Installation

### Prerequisites
- Node.js `>= 20` (tested on `v22.18.0`)
- npm `>= 10`
- Docker Desktop (for local MongoDB replica set `rs0`) **or** a MongoDB Atlas connection string

### 1. Clone & Install Dependencies
```bash
git clone <your-public-repo-url>
cd financy
npm install
npm --prefix server install
npm --prefix client install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` at the project root and update values as needed:
```bash
cp .env.example .env
```
Key variables:
- `MONGO_URI`: MongoDB replica set URI (default: `mongodb://127.0.0.1:27017/financy?replicaSet=rs0`)
- `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET`: 32+ character secrets
- `CLIENT_ORIGIN`: Allowed frontend origin (`http://localhost:5173` for local dev)

### 3. Start MongoDB Replica Set (Local via Docker)
```bash
docker compose up -d mongo
```
*(Wait a few seconds for the healthcheck to initialize replica set `rs0`.)*

---

## Running the Application

### Development Mode (API + React SPA concurrently)
```bash
npm run dev
```
- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:5000/api/v1`
- Liveness / Readiness Probes: `GET /api/v1/health`, `GET /api/v1/ready`

### Running Tests & Linting
```bash
# Lint backend and frontend
npm run lint

# Run backend unit + integration tests (uses in-memory MongoDB replica set)
npm run test:server

# Run frontend unit + component tests
npm run test:client

# Build production frontend bundle
npm run build
```

---

## Screenshots & Demonstration

> Replace these placeholders with actual screenshots and/or a short walkthrough GIF/video link before final submission.

- **Dashboard Overview**: `![Dashboard](./docs/screenshots/dashboard.png)`
- **Transaction Ledger & Filters**: `![Transactions](./docs/screenshots/transactions.png)`
- **Monthly Budget Guardrails**: `![Budgets](./docs/screenshots/budgets.png)`
- **Demo Video**: `<add-loom-or-youtube-unlisted-link>`

---

## AI Development Experience — Code0 (`frigga.code0`)

> **Action required before submitting**: Open this project in VS Code with the [Code0 Extension](https://marketplace.visualstudio.com/items?itemName=frigga.code0), execute 3–5 real development/review/test/debugging tasks with Code0, verify the outputs independently, and fill in your actual observations below.

### Activity 1 — [Example: Transaction ACID Rollback & Edge-Case Review]
- **How Code0 helped**: `<describe what you asked Code0 to analyze, generate, or refactor>`
- **What I independently verified**: `<describe the tests, curl requests, or code checks you ran>`
- **Final outcome**: `<describe the verified result or bug fixed>`

### Activity 2 — [Example: MongoDB Aggregation Pipeline & Index Verification]
- **How Code0 helped**: `<describe prompt/workflow in Code0>`
- **What I independently verified**: `<e.g., verified $match ObjectId casting & IXSCAN>`
- **Final outcome**: `<outcome>`

### Activity 3 — [Example: React Axios Refresh Interceptor & UI State Sync]
- **How Code0 helped**: `<describe prompt/workflow in Code0>`
- **What I independently verified**: `<e.g., tested 401 retry behavior & query invalidation>`
- **Final outcome**: `<outcome>`

### Activity 4 — [Example: Integration & Component Test Expansion]
- **How Code0 helped**: `<describe prompt/workflow in Code0>`
- **What I independently verified**: `<e.g., ran Vitest suite and checked assertions>`
- **Final outcome**: `<outcome>`

---

## Known Limitations

1. **Single Currency per Account/User**: Live multi-currency FX conversion is out of scope for this release.
2. **Recurring Flag Metadata**: Recurring entries (`weekly`, `monthly`, `yearly`) are tracked and surfaced as metadata rather than auto-posted by a background Redis/BullMQ scheduler.
3. **Manual & CSV Ledger**: Bank OpenBanking/Plaid synchronization is not integrated; users manage entries manually and can export CSV reports.

