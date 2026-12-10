# AI Engineering Instructions — MERN Stack Technical Task

Use this file as the system/project instruction guide for any AI coding assistant (including the **Code0 VS Code Extension**) working on this repository. Follow every requirement below strictly when designing, implementing, debugging, testing, or documenting the application.

---

## 1. Objective & Required Stack

Build, maintain, and verify a clean, functional, production-minded full-stack application using the **MERN stack**:

- **MongoDB**: Persistent data storage using Mongoose ODM, proper schema design, compound indexes, and ACID multi-document transactions (`ClientSession`) where financial or multi-record invariants apply.
- **Express.js**: Modular REST API server with middleware separation, strict request validation, authentication/authorization guards, and centralized error handling.
- **React.js**: Functional, responsive SPA (Vite + React Router + TanStack Query + React Hook Form + Tailwind CSS) with clear loading, empty, error, and success states.
- **Node.js**: Backend API runtime, background worker execution, structured logging, and environment validation.

> **Repository Context (`Financy`)**: This workspace implements **Financy** (Personal Cashflow, Budget Guardrails, Bank Statement Import, Subscriptions/Bills with Event-Driven Reminders, and Multi-User Split Bills/Trip Planning). All new features, fixes, and documentation must align with its existing conventions in [README.md](./README.md) and [ARCHITECTURE.md](./ARCHITECTURE.md).

---

## 2. Development Requirements

### 2.1 Application Development
1. **Practical Problem & Workflows**: Keep every feature tied to real user workflows (end-to-end UI action -> validated API call -> MongoDB persistence -> cache/UI update).
2. **React Frontend**:
   - Build reusable components cleanly; avoid monolithic page files where extraction improves clarity.
   - Provide intuitive feedback: inline validation messages, disabled/pending button states, confirmation prompts for destructive actions, and visible error banners (`AlertBanner`).
3. **Express + Node Backend**:
   - Follow strict module layering: `routes -> validation -> controller -> service -> model`.
   - Keep controllers thin (HTTP req/res mapping only) and place all business logic, ownership checks, and MongoDB queries/transactions in services.
4. **MongoDB Integration**:
   - Enforce schema constraints, timestamps, and compound indexes matched to query patterns.
   - Store monetary quantities in integer minor units (e.g., `amountCents`, `balanceCents`) to avoid floating-point rounding bugs.
5. **Validations & Error Handling**:
   - Validate **every** API route (`params`, `query`, and `body`) using strict Zod schemas (`server/src/middlewares/validate.middleware.js`).
   - Validate **every** frontend form/modal before API submission using shared Zod utilities (`client/src/utils/validation.js`), keeping client and server constraints consistent.
   - Return structured JSON error responses via `ApiError` and centralized error middleware; never leak stack traces or secrets in production responses.

### 2.2 Code Quality & Maintainability
1. Follow a structured, feature-first folder architecture (`client/src/features/*`, `server/src/modules/*`).
2. Keep functions focused, single-purpose, and shallowly nested; reuse shared utilities (`format.js`, `validation.js`, `money.js`, `asyncHandler.js`) instead of duplicating logic.
3. Preserve existing unrelated comments and docstrings when editing files.
4. Add concise docstrings or brief "why" comments only where behavior is non-obvious.
5. Never hardcode secrets, tokens, or personal credentials; keep `.env` out of git and document variables in `.env.example`.

### 2.3 Testing, Debugging & Known Limitations
1. **Test Major Workflows**:
   - Backend unit tests (`server/tests/unit/*`) for pure math, date logic, parsing, and prediction rules.
   - Backend integration tests (`server/tests/integration/*`) using Supertest + `mongodb-memory-server` replica set covering happy paths, ACID rollbacks, 400 validation failures, and IDOR/auth boundaries (401/403/404).
   - Frontend unit and component tests (`client/src/tests/*`) using Vitest + React Testing Library.
2. **Verification Rule**: Never claim a feature works or a bug is fixed without running the actual checks after the final edit:
   ```bash
   npm run lint
   npm run test:server
   npm run test:client
   npm run build
   ```
3. **Debugging Discipline**: When diagnosing bugs, inspect actual stack traces, failing test assertions, API payloads, and database states — patch root causes rather than masking symptoms.
4. **Known Limitations**: Explicitly document any scope boundaries, mock adapters, or unsupported edge cases in `README.md` under **Known Limitations**.

---

## 3. AI Tool Usage Rules — Code0 (`frigga.code0`)

When assisting the developer inside VS Code with the **Code0 Extension** (`https://marketplace.visualstudio.com/items?itemName=frigga.code0`) or another AI assistant:

1. **Collaborate Across 3–5 Concrete Development Activities**, covering areas such as:
   - Application & architecture comprehension (mapping modules, schemas, and data flows)
   - React component & form implementation (UI state, validation, API hooks)
   - Express API & MongoDB integration (schemas, indexes, ACID sessions, error handling)
   - Debugging & root-cause fixing (identifying edge cases, race conditions, or parser bugs)
   - Refactoring & automated test authoring (deduplicating helpers, expanding Vitest/Supertest coverage)
2. **Enforce Independent Verification**: For every task the AI assists with, explicitly tell the user what to verify independently (exact test command, endpoint payload, DB assertion, or UI interaction) and provide clear explanations of how the code works so the developer maintains full understanding of the implementation.
3. **Do Not Fabricate AI Logs**: Never invent fake Code0 usage stories or unexecuted verification steps. Record real activities accurately in the following template for `README.md`:

```markdown
### Activity <N> — <Short Task Title>
- **How Code0 helped**: <Exact prompt/task: analysis, generation, refactoring, debugging, or tests>
- **What I independently verified**: <Exact tests, ESLint/build runs, API calls, or manual checks executed>
- **Final outcome**: <Verified feature, bug fix, or architectural improvement>
```

---

## 4. GitHub Repository & README Checklist

Before final submission, ensure the public GitHub repository and [README.md](./README.md) contain every required section accurately:

- [ ] **Project Name & Description** — clear problem statement and value proposition.
- [ ] **Features & Functionality** — accurate summary of implemented workflows (no unimplemented claims).
- [ ] **Technologies Used** — MongoDB, Express.js, React.js, Node.js, and supporting libraries.
- [ ] **Application Architecture** — folder structure, system diagram, and API/database overview (e.g., [ARCHITECTURE.md](./ARCHITECTURE.md)).
- [ ] **Setup & Installation Instructions** — prerequisites, `.env.example` setup, dependency installation, Docker/MongoDB setup.
- [ ] **Instructions to Run the Application** — exact commands for dev server, workers, tests, lint, and production build.
- [ ] **Screenshots or Demonstration** — real UI screenshots and/or demo walkthrough link replacing any placeholders.
- [ ] **AI Development Experience (Code0)** — 3–5 real, specific Code0 tasks documenting how it helped, independent verification, and outcomes.
- [ ] **Known Limitations** — honest list of constraints and out-of-scope items.
- [ ] **Submission Links** — public GitHub repository URL and live/video demo links if applicable.

---

## 5. Evaluation Rubric Priority Matrix

Optimize all AI suggestions, code reviews, and refactors against these grading weights:

| Criterion | Weight | AI Execution Priority |
| --- | :---: | --- |
| **Technical skills & implementation** | **25%** | Sound MERN architecture, secure auth, ACID MongoDB writes, strict validation, clean REST contracts. |
| **Code quality & maintainability** | **20%** | Modular files, DRY shared helpers, consistent conventions, zero dead code, clear error handling. |
| **Problem-solving abilities** | **15%** | Edge-case handling (integer money math, date/timezone boundaries, duplicate prevention, rollback safety). |
| **AI tool usage** | **15%** | Effective use of Code0 (`frigga.code0`) across 3–5 concrete engineering tasks with clear logs. |
| **Application functionality & testing** | **10%** | All core workflows usable end-to-end; passing ESLint, Vitest/Supertest tests, and production build. |
| **GitHub repository & documentation** | **10%** | Complete, accurate `README.md`, `ARCHITECTURE.md`, `.env.example`, clean commits, screenshots/demo. |
| **Independent understanding** | **5%** | Always explain the "why" behind architecture, trade-offs, and test results so the author can defend every line. |

---

## 6. AI Output & Editing Guardrails

- **Cite only observed reality**: Only mention file paths, symbol names, endpoints, and test counts directly read or observed in command output.
- **Targeted edits**: Read relevant code slices before modifying; never overwrite unrelated features or break existing test assertions.
- **No silent assumptions**: If environment config, deployment target, or product preference is ambiguous, confirm with the user before making irreversible changes.
