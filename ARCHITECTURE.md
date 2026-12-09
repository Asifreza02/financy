# Financy — Production-Level MERN Architecture

Financy is a full-stack **Personal Cashflow & Budget Guardrails** application built with **MongoDB, Express.js, React.js, and Node.js**. It solves a practical everyday problem: individuals and freelancers often discover overspending only at the end of the month because transactions, wallet balances, and category budgets live in disconnected spreadsheets or bank statements.

---

## 1. Core Features & User Workflows

1. **Authentication & Session Security**: Register, login, silent refresh-token rotation with reuse detection, logout, and profile view.
2. **Accounts / Wallets**: Manage bank, cash, credit, or savings wallets. Wallet balances update atomically inside MongoDB transactions whenever ledger entries are created, edited, or deleted.
3. **Transaction Ledger**: Create, edit, delete, filter (date range, category, type, account, search), paginate, and export CSV entries using integer minor units (`amountCents`) to eliminate floating-point precision drift.
4. **Budget Guardrails**: Set monthly spending limits per expense category (`YYYY-MM`); track real-time utilization (`spentCents / limitCents`) with status tiers (`HEALTHY < 80%`, `WARNING 80–99%`, `EXCEEDED >= 100%`).
5. **Analytics Dashboard**: Monthly cashflow KPIs, net savings rate, category breakdown, and multi-month cashflow trends powered by MongoDB Aggregation Pipelines.

---

## 2. High-Level System Architecture

```mermaid
flowchart TD
    Browser["React 18 SPA (Vite + TanStack Query + Tailwind)"]
    Edge["Reverse Proxy / CDN (HTTPS + Gzip + Security Headers)"]
    MW["Express Middleware Pipeline (Helmet, CORS, RateLimit, RequestId, Zod)"]
    Modules["Modular Domain Services (Auth, Accounts, Transactions, Budgets, Analytics)"]
    Mongo["MongoDB Replica Set (Mongoose ODM + ACID Sessions + Indexes)"]
    Logs["Structured Logger (Pino JSON + Request Correlation)"]

    Browser -->|"HTTPS JSON + HttpOnly Cookie"| Edge
    Edge -->|"Proxied /api/v1/*"| MW
    MW -->|"Validated DTOs"| Modules
    Modules -->|"Mongoose Queries & Aggregations"| Mongo
    MW --> Logs
    Modules --> Logs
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
├── docker-compose.yml                  # Local MongoDB single-node replica set (rs0)
├── .env.example
├── client/                             # React.js SPA (Vite + Tailwind + TanStack Query)
│   └── src/
│       ├── app/                        # ErrorBoundary, Providers, Router
│       ├── components/                 # Layout shell & reusable UI primitives
│       ├── features/                   # auth, dashboard, accounts, transactions, budgets
│       ├── hooks/                      # Shared React hooks
│       ├── services/                   # Axios client (single-flight refresh) & API modules
│       └── utils/                      # Currency/date formatting & CSV helpers
└── server/                             # Node.js + Express.js API
    ├── src/
    │   ├── config/                     # env, db, logger
    │   ├── middlewares/                # auth, validate, error, rateLimit, requestId
    │   ├── modules/                    # auth, users, accounts, categories, transactions, budgets, analytics
    │   ├── utils/                      # ApiError, ApiResponse, asyncHandler, money
    │   ├── app.js                      # Express app assembly (testable without listening)
    │   └── server.js                   # Server boot + graceful shutdown
    └── tests/
        ├── setup.js                    # mongodb-memory-server replica set harness
        ├── unit/                       # Pure domain logic & validator tests
        └── integration/                # Supertest API + DB + auth + ACID tests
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
    ACCOUNTS ||--o{ TRANSACTIONS : "debits_or_credits"
    CATEGORIES ||--o{ TRANSACTIONS : "classifies"
    CATEGORIES ||--o{ BUDGETS : "limits"

    USERS {
        ObjectId _id PK
        string name
        string email UK
        string passwordHash
        string currency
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
```

### Critical Indexes
- `users`: `{ email: 1 }` (`unique: true`)
- `refresh_tokens`: `{ tokenHash: 1 }` (`unique: true`), `{ expiresAt: 1 }` (`expireAfterSeconds: 0` TTL)
- `accounts`: `{ userId: 1, name: 1 }` (`unique: true`), `{ userId: 1, isArchived: 1 }`
- `categories`: `{ userId: 1, type: 1, name: 1 }` (`unique: true`)
- `transactions`: `{ userId: 1, occurredAt: -1 }`, `{ userId: 1, categoryId: 1, occurredAt: -1 }`, `{ userId: 1, accountId: 1, occurredAt: -1 }`
- `budgets`: `{ userId: 1, categoryId: 1, month: 1 }` (`unique: true`)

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

---

## 7. Known Scope Boundaries & Trade-offs

1. **Single Base Currency per User**: Multi-currency live FX conversion is intentionally out of scope.
2. **Recurring Schedule Metadata**: Recurring flags (`weekly`, `monthly`, `yearly`) record recurring commitments for visibility without a separate Redis/BullMQ worker cluster.
3. **Manual & CSV Ledger**: Bank OpenBanking/Plaid sync is not integrated; users manage entries directly and can export CSV reports.

