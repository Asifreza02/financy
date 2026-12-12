# Financy — Production-Level MERN Architecture

Financy is a full-stack **Personal Cashflow & Budget Guardrails** application built with **MongoDB, Express.js, React.js, and Node.js**. It solves a practical everyday problem: individuals and freelancers often discover overspending only at the end of the month because transactions, wallet balances, and category budgets live in disconnected spreadsheets or bank statements.

---

## 1. Core Features & User Workflows

1. **Authentication & Session Security**: Register, login, silent refresh-token rotation with reuse detection, logout, profile & notification preferences (`timezone`, `phoneE164`, `telegramChatId`, `notificationPrefs`).
2. **Accounts / Wallets**: Manage bank, cash, credit, or savings wallets. Wallet balances update atomically inside MongoDB transactions whenever ledger entries are created, edited, or deleted.
3. **Transaction Ledger & Auto-Category Prediction**: Create, edit, delete, filter (date range, category, type, account, search), paginate, and export CSV entries using integer minor units (`amountCents`). Live category prediction (`GET /api/v1/categories/predict` + client keyword rules) combines user merchant history, token similarity, and UPI/merchant rules.
4. **Bank Statement Import (CSV & Digital/Encrypted PDF)**: Parse `.csv` and digital `.pdf` statements (including password-protected PDFs, vertically centered multi-line tables, columnar Debit/Credit mapping, and running-balance verification), flag ledger duplicates via `importHash`, and commit accepted rows atomically.
5. **Subscriptions, Bills & Reminders**: Track fixed/variable recurring subscriptions and bills with month-end `billingDay` anchoring, normalized monthly/annual burn-rate KPIs, snooze/skip actions, and one-click ACID **Mark Paid** posting.
6. **Event-Driven Notification Service (Kafka + Outbox + Multi-Channel Dispatch)**: Schedule timezone-aware `24h`, `12h`, `6h`, and `1h` pre-payment reminders with quiet hours, MongoDB outbox deduplication, Kafka (`KRaft`) retry/DLQ topics, and dispatch via In-App Bell notifications, Nodemailer SMTP (`Mailpit` in dev), and free messaging adapters (Telegram Bot API / Meta WhatsApp Cloud API / mock).
7. **Budget Guardrails**: Set monthly spending limits per expense category (`YYYY-MM`); track real-time utilization (`spentCents / limitCents`) with status tiers (`HEALTHY < 80%`, `WARNING 80–99%`, `EXCEEDED >= 100%`).
8. **Analytics Dashboard**: Monthly cashflow KPIs, net savings rate, category breakdown, upcoming reminder strip, and multi-month cashflow trends powered by MongoDB Aggregation Pipelines.
9. **Multi-User Split Bills, Trip Discovery & Join-Request System**: Connect via `@username` or `+phone`, publish `private` / `link_only` / `public` trips with rotatable `TRP-*` codes, allow users to discover or preview trips and request to join (`approval_required` default or explicit `auto_approve_link`), enforce atomic capacity (`maxMembers`), manage owner-only Approve/Reject/Block queues, split expenses (`equal`, `exact`, `percent`, `shares`) with simplified debts and ACID wallet settlements, chat via SSE, and plan day-by-day trip itineraries.

---

## 2. High-Level System Architecture

```mermaid
flowchart TD
    Browser["React 18 SPA (Vite + TanStack Query + Tailwind)"]
    Edge["Reverse Proxy / CDN (HTTPS + Gzip + Security Headers)"]
    MW["Express Middleware Pipeline (Helmet, CORS, RateLimit, RequestId, Zod, Multer)"]
    Modules["Domain Services (Auth, Accounts, Categories/Predictor, Transactions, Statements, Subscriptions, Budgets, Analytics, Notifications)"]
    Worker["Notification Worker (Scheduler Poller + Kafka Consumers + Retry/DLQ)"]
    Kafka["Apache Kafka (KRaft: notifications.requested, retry.*, dlq, billing.events)"]
    Channels["Delivery Channels (In-App Bell, Nodemailer SMTP/Mailpit, Telegram / Meta WhatsApp Cloud)"]
    Mongo["MongoDB Replica Set (Mongoose ODM + ACID Sessions + Indexes)"]
    Logs["Structured Logger (Pino JSON + Request Correlation)"]

    Browser -->|"HTTPS JSON / Multipart + HttpOnly Cookie"| Edge
    Edge -->|"Proxied /api/v1/*"| MW
    MW -->|"Validated DTOs"| Modules
    Modules -->|"Mongoose Queries & ACID Transactions"| Mongo
    Modules -->|"Billing Events"| Kafka
    Worker -->|"Outbox Sweep & Pre-Send Guard"| Mongo
    Worker -->|"Publish / Consume"| Kafka
    Worker -->|"Dispatch"| Channels
    MW --> Logs
    Modules --> Logs
    Worker --> Logs
```

### Architectural Principles
- **Modular Monolith (Feature-First)**: Domain modules isolate `routes -> validation -> controller -> service -> model` cleanly without premature microservices overhead.
- **Controller–Service Separation**: Controllers handle HTTP request/response mapping only; Services enforce business rules, ownership invariants, and MongoDB ACID sessions.
- **Financial Precision**: All monetary amounts are stored as integers in minor units (`amountCents`, e.g., `$12.50` -> `1250`) and formatted only at the UI layer.
- **Fail-Fast Configuration**: Startup environment variables are validated with Zod (`server/src/config/env.js`).

---

## 3. Repository & Folder Structure

```text
financy/
├── .github/workflows/ci.yml            # Lint, backend tests, frontend tests & build
├── ARCHITECTURE.md                     # System & database architecture specification
├── README.md                           # Project setup, features, and run commands
├── docker-compose.yml                  # MongoDB (rs0), Kafka (KRaft), Kafka UI, Mailpit
├── .env.example
├── client/                             # React.js SPA (Vite + Tailwind + TanStack Query)
│   └── src/
│       ├── app/                        # ErrorBoundary, Providers, Router
│       ├── components/                 # Layout shell (incl. Reminder Bell) & UI primitives
│       ├── features/                   # auth, dashboard, accounts, transactions, statements, subscriptions, budgets, groups
│       ├── services/                   # Axios client (single-flight refresh) & API modules
│       ├── tests/                      # Vitest + React Testing Library UI & validation tests
│       └── utils/                      # Currency/date formatting, shared Zod validation & client category predictor
└── server/                             # Node.js + Express.js API & Notification Worker
    ├── src/
    │   ├── config/                     # env, db, logger
    │   ├── middlewares/                # auth, validate, error, rateLimit, requestId
    │   ├── modules/                    # auth, users, accounts, categories, transactions, budgets, analytics, statements, subscriptions, notifications, groups (+ trips discovery & join requests)
    │   ├── utils/                      # ApiError, ApiResponse, asyncHandler, money
    │   ├── workers/                    # notificationWorker.js (Kafka consumers + scheduler)
    │   ├── app.js                      # Express app assembly (testable without listening)
    │   └── server.js                   # Server boot + graceful shutdown
    └── tests/
        ├── setup.js                    # mongodb-memory-server replica set harness
        ├── unit/                       # Pure domain, parser, predictor & date-math tests
        └── integration/                # Supertest API + DB + auth + ACID + notification tests
```

---

## 4. Database Schema & Indexing Strategy

```mermaid
erDiagram
    USERS ||--o{ REFRESH_TOKENS : "owns"
    USERS ||--o{ ACCOUNTS : "owns"
    USERS ||--o{ CATEGORIES : "defines"
    USERS ||--o{ TRANSACTIONS : "records"
    USERS ||--o{ BUDGETS : "sets"
    USERS ||--o{ SUBSCRIPTIONS : "tracks"
    USERS ||--o{ IN_APP_NOTIFICATIONS : "receives"
    USERS ||--o{ GROUP_MEMBERS : "participates"
    USERS ||--o{ TRIP_JOIN_REQUESTS : "requests"
    GROUPS ||--o{ GROUP_MEMBERS : "has"
    GROUPS ||--o{ TRIP_JOIN_REQUESTS : "receives"
    GROUPS ||--o{ SHARED_EXPENSES : "tracks"
    GROUPS ||--o{ SETTLEMENTS : "records"
    GROUPS ||--o{ TRIP_ITEMS : "plans"
    GROUPS ||--o{ GROUP_MESSAGES : "streams"
    ACCOUNTS ||--o{ TRANSACTIONS : "debits_or_credits"
    ACCOUNTS ||--o{ SUBSCRIPTIONS : "funds"
    CATEGORIES ||--o{ TRANSACTIONS : "classifies"
    CATEGORIES ||--o{ BUDGETS : "limits"
    CATEGORIES ||--o{ SUBSCRIPTIONS : "classifies"
    SUBSCRIPTIONS ||--o{ CYCLE_REMINDERS : "tracks_cycle"
    SUBSCRIPTIONS ||--o{ NOTIFICATION_DELIVERIES : "schedules"
    SUBSCRIPTIONS ||--o{ TRANSACTIONS : "generates_on_pay"

    USERS {
        ObjectId _id PK
        string name
        string email UK
        string passwordHash
        string currency
        string timezone
        string phoneE164
        string telegramChatId
        object notificationPrefs
        datetime createdAt
    }
    REFRESH_TOKENS {
        ObjectId _id PK
        ObjectId userId FK
        string tokenHash UK
        string familyId
        boolean isRevoked
        datetime expiresAt
    }
    ACCOUNTS {
        ObjectId _id PK
        ObjectId userId FK
        string name
        string type
        int balanceCents
        boolean isArchived
    }
    CATEGORIES {
        ObjectId _id PK
        ObjectId userId FK
        string name
        string type
        string color
        boolean isDefault
    }
    TRANSACTIONS {
        ObjectId _id PK
        ObjectId userId FK
        ObjectId accountId FK
        ObjectId categoryId FK
        ObjectId subscriptionId FK
        string subscriptionCycleKey
        string importHash
        string type
        int amountCents
        string description
        datetime occurredAt
        boolean isRecurring
        string recurringInterval
    }
    BUDGETS {
        ObjectId _id PK
        ObjectId userId FK
        ObjectId categoryId FK
        string month
        int limitCents
    }
    SUBSCRIPTIONS {
        ObjectId _id PK
        ObjectId userId FK
        ObjectId accountId FK
        ObjectId categoryId FK
        string kind
        string name
        int amountCents
        boolean isVariableAmount
        string cadence
        int billingDay
        datetime nextDueDate
        string dueTimeLocal
        datetime nextDueAt
        int remindDaysBefore
        array reminderOffsetsHours
        string status
    }
    CYCLE_REMINDERS {
        ObjectId _id PK
        ObjectId userId FK
        ObjectId subscriptionId FK
        string cycleKey
        string status
        datetime snoozedUntil
    }
    NOTIFICATION_DELIVERIES {
        ObjectId _id PK
        ObjectId userId FK
        ObjectId subscriptionId FK
        string cycleKey
        int offsetHours
        string channel
        string status
        int attemptCount
        datetime scheduledFor
        datetime sentAt
    }
    IN_APP_NOTIFICATIONS {
        ObjectId _id PK
        ObjectId userId FK
        ObjectId subscriptionId FK
        string cycleKey
        int offsetHours
        string title
        string severity
        boolean isRead
    }
```

### Critical Indexes
- `users`: `{ email: 1 }` (`unique: true`)
- `refresh_tokens`: `{ tokenHash: 1 }` (`unique: true`), `{ expiresAt: 1 }` (`expireAfterSeconds: 0` TTL)
- `accounts`: `{ userId: 1, name: 1 }` (`unique: true`), `{ userId: 1, isArchived: 1 }`
- `categories`: `{ userId: 1, type: 1, name: 1 }` (`unique: true`)
- `transactions`: `{ userId: 1, occurredAt: -1 }`, `{ userId: 1, categoryId: 1, occurredAt: -1 }`, `{ userId: 1, accountId: 1, occurredAt: -1 }`, `{ userId: 1, importHash: 1 }` (`sparse: true`), `{ userId: 1, subscriptionId: 1, subscriptionCycleKey: 1 }` (`unique` partial index)
- `budgets`: `{ userId: 1, categoryId: 1, month: 1 }` (`unique: true`)
- `subscriptions`: `{ userId: 1, status: 1, nextDueDate: 1 }`, `{ userId: 1, kind: 1, status: 1 }`, `{ status: 1, reminderEnabled: 1, nextDueAt: 1 }`
- `cycle_reminders`: `{ userId: 1, subscriptionId: 1, cycleKey: 1 }` (`unique: true`)
- `notification_deliveries`: `{ subscriptionId: 1, cycleKey: 1, offsetHours: 1, channel: 1 }` (`unique: true`), `{ userId: 1, createdAt: -1 }`
- `in_app_notifications`: `{ userId: 1, isRead: 1, createdAt: -1 }`, `{ userId: 1, subscriptionId: 1, cycleKey: 1, offsetHours: 1 }` (`unique` partial index)
- `worker_locks`: `{ expiresAt: 1 }` (`expireAfterSeconds: 0` TTL)
- `groups`: `{ kind: 1, visibility: 1, joinPolicy: 1, startDate: 1 }`, `{ inviteCode: 1 }` (`unique` partial index)
- `group_members`: `{ groupId: 1, memberKey: 1 }` (`unique: true`), `{ userId: 1, status: 1 }`, `{ invitedPhoneE164: 1, status: 1 }`
- `trip_join_requests`: `{ groupId: 1, applicantUserId: 1 }` (`unique` partial index where `status: 'pending'`), `{ groupId: 1, status: 1, createdAt: -1 }`, `{ applicantUserId: 1, status: 1, createdAt: -1 }`

---

## 5. Authentication & Security Flow

```mermaid
sequenceDiagram
    participant C as React Client
    participant A as Express Auth Middleware
    participant S as Auth Service
    participant DB as MongoDB

    C->>S: POST /api/v1/auth/login (email, password)
    S->>DB: Verify bcrypt hash + store SHA-256 refreshToken
    S-->>C: 200 OK { accessToken (15m), user } + Set-Cookie: refreshToken (HttpOnly)

    C->>A: GET /api/v1/transactions (Authorization: Bearer accessToken)
    A-->>C: 401 TOKEN_EXPIRED

    C->>S: POST /api/v1/auth/refresh (Cookie: refreshToken)
    S->>DB: Find tokenHash & check isRevoked
    alt Token valid
        S->>DB: Revoke old token, issue new token in same familyId
        S-->>C: 200 OK { new accessToken } + Set-Cookie: new refreshToken
        C->>A: Retry original request with new accessToken
    else Reuse detected (isRevoked == true)
        S->>DB: Revoke entire token familyId
        S-->>C: 401 SESSION_COMPROMISED -> Force re-login
    end
```

### Security Controls
- **Helmet & Strict CORS**: Explicit `CLIENT_ORIGIN` allowlist with `credentials: true`.
- **Rate Limiting**: Global API limiter + strict limiter on `/api/v1/auth/login` and `/api/v1/auth/register`.
- **Zod Strict Validation**: Every `body`, `query`, and `params` is validated at the boundary (`req.body` stripped/rejected on unknown fields, blocking NoSQL operator injection).
- **IDOR Prevention**: Every database read/write scopes explicitly by `userId: req.user.id`.
- **In-Memory Access Tokens**: React keeps the short-lived JWT in memory only (never `localStorage`), relying on the `HttpOnly` refresh cookie on reload.

---

## 6. Standardized API Contract

- **Success**: `{ success: true, data, meta?, requestId }`
- **Error**: `{ success: false, error: { code, message, details?, requestId } }`
- **Health Probes**: `GET /api/v1/health` (liveness) and `GET /api/v1/ready` (MongoDB ping).
- **Domain Modules**:
  - `/api/v1/auth` — register, login, refresh, logout, profile & notification preferences (`PATCH /me`)
  - `/api/v1/accounts`, `/api/v1/categories` (incl. `GET /predict`), `/api/v1/transactions` (incl. `GET /export.csv`)
  - `/api/v1/statements` — `POST /parse` (5MB Multer CSV/PDF) & `POST /commit` (512KB JSON batch limit)
  - `/api/v1/subscriptions` — CRUD, `GET /reminders`, `POST /:id/pay`, `POST /:id/skip`, `POST /:id/snooze`, `POST /:id/dismiss`
  - `/api/v1/notifications` — `GET /`, `PATCH /:id/read`, `POST /read-all`, `GET /deliveries`, `POST /test`, `POST /sweep`
  - `/api/v1/users/lookup` & `/api/v1/groups` — exact `@username`/`+phone` lookup, groups/trips CRUD, settings, `rotate` invite code, `leave`, owner join-request queue (`review`/`withdraw`), split bills, ACID settlements, SSE `/stream`, inline comments/chat, and trip planner items
  - `/api/v1/trips` — `GET /discover`, `GET /my-requests`, `GET /join/:code`, `POST /join/:code` (rate-limited public/link preview and join requests)
  - `/api/v1/budgets`, `/api/v1/analytics`

---

## 7. Known Scope Boundaries & Trade-offs

1. **Single Base Currency per User**: Multi-currency live FX conversion is intentionally out of scope.
2. **Explicit Payment Confirmation (`autoPay` metadata)**: The Kafka/MongoDB notification worker schedules and dispatches `24h`, `12h`, `6h`, and `1h` pre-payment reminders automatically, while ledger debits require explicit one-click **Mark Paid** confirmation (preventing silent background balance changes).
3. **Manual & Statement-Import Ledger**: Live bank OpenBanking/Plaid synchronization is not integrated; users manage entries manually or upload `.csv`/digital `.pdf` statements (scanned image-only PDFs without selectable text are rejected cleanly).
4. **Free-Tier Messaging Adapters**: Mobile chat delivery uses zero-cost channels (**Telegram Bot API**, **Meta WhatsApp Cloud API** free service tier, or local `mock` transport) behind a unified messaging adapter.

