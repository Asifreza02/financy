# Financy — Personal Cashflow & Budget Guardrails

Financy is a full-stack **MERN** (`MongoDB`, `Express.js`, `React.js`, `Node.js`) personal finance application designed to help individuals and freelancers track multi-wallet cashflow, spot recurring commitments, and enforce monthly category budgets before overspending occurs.

---

## Key Features & Workflows

- **Secure Dual-Token Authentication**: Register, sign in, and stay signed in via short-lived in-memory JWT access tokens (`15m`) paired with rotating `HttpOnly` refresh cookies (`7d`) and reuse-detection family revocation.
- **Multi-Wallet Accounts**: Create checking, savings, cash, or credit wallets, archive inactive wallets, and protect historical ledgers from accidental deletion.
- **ACID Transaction Ledger**: Create, edit, delete, search, filter, paginate, and export CSV transactions with color-coded income (green) and expense (red) entries. Every write executes inside a MongoDB `ClientSession` transaction so `Account.balanceCents` stays strictly synchronized with the ledger.
- **Automatic Category Prediction**: Automatically suggests categories as you type in the New Transaction modal (`GET /api/v1/categories/predict`) and during statement review using CSV hints, exact & token-level majority-vote history matching, word-boundary category matching, and merchant/UPI keyword rules.
- **CSV & Digital PDF Bank Statement Import (Including Password-Protected PDFs)**: Upload `.csv` or text-based `.pdf` bank/UPI statements (including multi-line vertically centered SBI/Indian bank tables, `DEP TFR`/`WDL TFR`, `UPI/CR`/`UPI/DR`, columnar Debit/Credit X-mapping, running-balance verification, and in-memory PDF decryption) with duplicate detection and an interactive per-row **Accept / Reject** review table before committing atomically to MongoDB.
- **Subscriptions, Bills & Reminders**: Track fixed and variable recurring subscriptions and bills (`weekly`, `biweekly`, `monthly`, `quarterly`, `yearly`) with normalized monthly/annual burn-rate KPIs, month-end `billingDay` clamping, snooze/skip actions, and one-click ACID **Mark Paid** posting.
- **Event-Driven Notification Pipeline (Kafka + In-App + Email + Free Messaging)**: Timezone-aware pre-payment reminders (`1 day`, `12 hours`, `6 hours`, and `1 hour` before local due time) with quiet hours, MongoDB outbox deduplication, Apache Kafka (`KRaft`) retry/DLQ topics, Nodemailer SMTP (`Mailpit` in local dev), persistent In-App Bell notifications, and free messaging adapters (Telegram Bot API / Meta WhatsApp Cloud API / mock).
- **Multi-User Split Bills, Group Chat & Trip Planning with Join Requests**: Connect with peers via unique `@username` or E.164 phone number (auto-linking pending phone invites on signup), publish private, invite-link (`TRP-*`), or public discoverable trips (`/trips/discover`, `/trips/join/:code`), enforce capacity limits (`maxMembers`), manage owner-only **Join Requests** (`Approve` / `Reject` cooldown / `Block` / `Withdraw`), split expenses (`equal`, `exact`, `percent`, `shares`) with exact minor-unit math and debt simplification, settle with optional ACID ledger sync, comment inline with `@mentions`, chat via live SSE, and plan trip itineraries against a trip budget.
- **End-to-End Schema Validation**: Strict Zod `.strict()` DTO validation on every Express API route (`params`, `query`, `body`) paired with shared React Hook Form + Zod helpers (`client/src/utils/validation.js`) across all forms and modals.
- **Integer Minor-Unit Precision**: All amounts are stored in integer minor units (`amountCents`) to eliminate IEEE-754 floating-point drift.
- **Monthly Category Budget Guardrails**: Configure monthly expense limits per category (`YYYY-MM`) with automated status tiers (`HEALTHY < 80%`, `WARNING 80–99%`, `EXCEEDED >= 100%`).
- **Analytics Dashboard**: Monthly KPIs, net savings rate, 6-month income-vs-expense trend chart, upcoming bill/subscription alerts, and category expense breakdown powered by MongoDB Aggregation Pipelines.

---

## Technology Stack

- **Frontend**: React 18, Vite, React Router, TanStack Query, Axios (single-flight 401 refresh queue), React Hook Form + Zod, Tailwind CSS, Recharts, Lucide Icons.
- **Backend**: Node.js 22, Express.js, Mongoose ODM, Zod strict validation, Pino structured logging, Helmet, CORS, Express Rate Limit, bcryptjs, jsonwebtoken, Multer, `csv-parse`, `pdfjs-dist`, `KafkaJS`, `Nodemailer`.
- **Database & Messaging**: MongoDB 7+ (Replica Set `rs0` / MongoDB Atlas) with compound indexes and ACID multi-document transactions; Apache Kafka (`KRaft`) + Kafka UI + Mailpit for event-driven notifications.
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
git clone https://github.com/Asifreza02/Financy.git
cd Financy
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
- `KAFKA_ENABLED` / `KAFKA_BROKERS`: Set `KAFKA_ENABLED=true` with `localhost:9092` when running Kafka via Docker (defaults to `false` for zero-broker in-process reminder dispatch)
- `SMTP_HOST` / `SMTP_PORT` / `SMTP_FROM`: Email transport settings (defaults to local Mailpit at `127.0.0.1:1025`)
- `MESSAGING_PROVIDER`: Free messaging adapter (`mock`, `telegram`, or `meta_cloud`) with `TELEGRAM_BOT_TOKEN` or `META_WA_*`

### 3. Start Local Infrastructure (MongoDB, Kafka, Mailpit via Docker)
```bash
# Start MongoDB replica set only (in-process notification mode)
docker compose up -d mongo

# Or start full stack (MongoDB + Apache Kafka KRaft + Kafka UI + Mailpit)
docker compose up -d
```
*(Wait a few seconds for the MongoDB healthcheck to initialize replica set `rs0`.)*

---

## Running the Application

### Development Mode
```bash
# API + React SPA concurrently
npm run dev

# API + Notification Worker + React SPA concurrently
npm run dev:all
```
- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:5000/api/v1`
- Liveness / Readiness Probes: `GET /api/v1/health`, `GET /api/v1/ready`
- Mailpit Inbox UI (when running Docker stack): `http://localhost:8025`
- Kafka UI (when running Docker stack): `http://localhost:8080`

### Running Tests & Linting
```bash
# Lint backend and frontend
npm run lint

# Run backend + frontend tests together
npm test

# Run backend unit + integration tests (uses in-memory MongoDB replica set)
npm run test:server

# Run frontend unit + component tests
npm run test:client

# Build production frontend bundle
npm run build
```

---

## Screenshots & Demonstration

- **GitHub Repository**: https://github.com/Asifreza02/Financy

### 1. Financial Overview Dashboard
![Financial Overview Dashboard](./docs/screenshots/dashboard.png)

### 2. Transaction Ledger (Income & Expense Color Coding)
![Transaction Ledger](./docs/screenshots/transactions.png)

### 3. Bank Statement Import (CSV & PDF)
![Import Bank Statement](./docs/screenshots/import-statement.png)

### 4. Subscriptions, Bills & Pre-Payment Reminders
![Subscriptions and Bills](./docs/screenshots/subscriptions.png)

### 5. Multi-User Trips, Join Requests & Split Bills
![Trips and Split Bills](./docs/screenshots/trips-splits.png)

### 6. Monthly Budget Guardrails
![Monthly Budget Guardrails](./docs/screenshots/budgets.png)

### 7. Accounts & Categories
![Accounts and Categories](./docs/screenshots/accounts.png)

---

## AI Development Experience — Code0 (`frigga.code0`)

> **Action required before submitting**: Open this project in VS Code with the [Code0 Extension](https://marketplace.visualstudio.com/items?itemName=frigga.code0), execute 3–5 real development, debugging, refactoring, or testing tasks with Code0, verify the outputs independently, and replace the template entries below with your actual session notes.

### Activity 1 — [Example: ACID Balance & Split Settlement Concurrency Review]
- **How Code0 helped**: `<describe what you asked Code0 to analyze, generate, or refactor>`
- **What I independently verified**: `<describe tests, curl requests, or MongoDB session checks you ran>`
- **Final outcome**: `<describe the verified result or bug fixed>`

### Activity 2 — [Example: Trip Join-Request Approval & Capacity Guardrail]
- **How Code0 helped**: `<describe prompt/workflow in Code0>`
- **What I independently verified**: `<e.g., verified owner-only 403 boundary & atomic activeMemberCount check via Supertest>`
- **Final outcome**: `<outcome>`

### Activity 3 — [Example: Kafka Notification Worker & Multi-Channel Dispatch]
- **How Code0 helped**: `<describe prompt/workflow in Code0>`
- **What I independently verified**: `<e.g., checked Kafka topics in localhost:8080, Gmail SMTP/Mailpit delivery, and Telegram bot dispatch>`
- **Final outcome**: `<outcome>`

### Activity 4 — [Example: End-to-End Zod Form Validation & Component Testing]
- **How Code0 helped**: `<describe prompt/workflow in Code0>`
- **What I independently verified**: `<e.g., ran npm run lint, npm test, and npm run build>`
- **Final outcome**: `<outcome>`

---

## Known Limitations

1. **Single Currency per Account/User**: Live multi-currency FX conversion is out of scope for this release.
2. **Explicit Payment Confirmation (`autoPay` badge)**: Subscriptions and bills dispatch automated multi-offset reminders (`24h`, `12h`, `6h`, `1h`) via the notification worker/Kafka pipeline, while `Account.balanceCents` updates only upon explicit one-click **Mark Paid** confirmation (preventing silent background debits).
3. **Manual & Statement-Import Ledger**: Live bank OpenBanking/Account-Aggregator API sync is not integrated; users manage entries manually or upload `.csv`/digital `.pdf` statements (scanned image-only PDFs without OCR text are rejected cleanly).
4. **Free Messaging & Email Transports**: Outbound chat reminders use free-tier channels (**Telegram Bot API**, **Meta WhatsApp Cloud API** free tier with approved templates, or local `mock`); plain carrier SMS is not integrated. Local Mailpit or free Gmail App Password SMTP suits dev/low-volume usage; external managed Kafka clusters requiring SASL/TLS need `sasl`/`ssl` added in `server/src/modules/notifications/kafka.js`.
5. **Pre-Submission Placeholders**: Real UI screenshots (`docs/screenshots/`) and real Code0 session notes above must be filled in by the author after running those checks locally before final GitHub evaluation.

