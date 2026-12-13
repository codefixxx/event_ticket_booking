# Event Ticket Booking System

Full-stack Event Ticket Booking System built for the Incubyte TDD Kata assessment using **NestJS**, **PostgreSQL + Prisma**, and **React + TypeScript + Tailwind CSS + shadcn/ui**.

---

## Overview & Key Features

- **Authentication & RBAC (`USER` / `ADMIN`):**
  - Public registration (`POST /api/auth/register`) always creates `USER` accounts with bcrypt-hashed passwords and normalized lowercase emails.
  - Admin accounts are provisioned via an idempotent Prisma seed script (`backend/prisma/seed.ts`).
  - JWT bearer authentication protects all `/api/events*` and `/api/bookings*` endpoints, with backend `RolesGuard` enforcing `ADMIN`-only operations.
- **Event Management (Admin):**
  - Create, update, list (with `?includePast=true` for admins), add seats (`POST /api/events/:id/add-seats`), and delete/cancel (`DELETE /api/events/:id`).
  - **Hybrid delete/cancel policy:** events with zero bookings are hard-deleted; events with existing bookings are marked `CANCELLED` and their `CONFIRMED` bookings are atomically cancelled (`EVENT_CANCELLED`) with `seatsAvailable` restored and price snapshots preserved.
  - **Reschedule audit trail:** updating `dateTime` records `previousDateTime`, `newDateTime`, `changedById`, and `changedAt` in `EventChangeHistory`.
- **Event Discovery & Booking (User & Admin):**
  - Browse upcoming active events (`dateTime >= now`) sorted by `dateTime ASC, id ASC`.
  - Search/filter by name, venue (case-insensitive partial match), category, date range, and Rupee price range (`minPrice`/`maxPrice` converted to integer paise).
  - Atomic ticket booking (`1..200` tickets per order) using PostgreSQL `SELECT ... FOR UPDATE` row locking (`Event -> Booking` global lock order) and `clock_timestamp()` checks to prevent overselling and past-event bookings.
  - Price snapshots (`unitPricePaise`, `totalPricePaise`) stored on every `Booking` so later event price updates never alter historical bookings.
  - Self-service booking cancellation (`POST /api/bookings/:id/cancel`) strictly isolated to the booking owner before the event starts.
- **Frontend SPA (`frontend/`):**
  - Landing page (`/`) with centered Login and Register modals, theme toggle (light/dark OKLCH theme persisted in `localStorage`), route-level code splitting (`React.lazy`), Rupee (`₹`) input conversion to integer paise, loading skeletons, disabled sold-out/started states, and responsive mobile support.

---

## Tech Stack

- **Backend:** NestJS, TypeScript, Prisma ORM, PostgreSQL (Neon), `class-validator`, `bcrypt`, `@nestjs/jwt`
- **Frontend:** React 19, TypeScript, React Router, Vite, Tailwind CSS v4, shadcn/ui, Lucide React
- **Testing:** Jest + Supertest (backend unit & PostgreSQL E2E), Vitest + React Testing Library (frontend unit/component), Playwright (full-stack browser E2E)

---

## Local Setup & Running

### Prerequisites
- Node.js 20+ and npm
- PostgreSQL database (configured for Neon dev and `neondb_test` test branches)

### 1. Backend Setup (`backend/`)

```bash
cd backend
npm install
```

Create `backend/.env.local` (for local dev) and `backend/.env.test` (for isolated tests against `neondb_test`) based on `backend/.env.example`:

```env
DATABASE_URL="postgresql://USER:PASSWORD@HOST/DB_NAME?sslmode=require"
DATABASE_URL_UNPOOLED="postgresql://USER:PASSWORD@HOST_UNPOOLED/DB_NAME?sslmode=require"

JWT_SECRET="replace-with-strong-secret"
JWT_EXPIRES_IN="1d"

ADMIN_NAME="Admin"
ADMIN_EMAIL="admin@email.com"
ADMIN_PASSWORD="admin"

CORS_ORIGINS="http://localhost:5173"
```

Run Prisma migrations, seed the admin user, and start the backend:

```bash
npx prisma migrate deploy
npm run db:seed
npm run start:dev
```

The API listens on `http://localhost:3000`.

### 2. Frontend Setup (`frontend/`)

```bash
cd frontend
npm install
```

Optionally create `frontend/.env` from `frontend/.env.example`:

```env
VITE_API_BASE_URL=http://localhost:3000
```

Start the Vite development server:

```bash
npm run dev
```

Open `http://localhost:5173/` in your browser.

---

## API Endpoints

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public | Register a `USER` account |
| `POST` | `/api/auth/login` | Public | Authenticate and receive JWT |
| `GET` | `/api/events` | Authenticated (`?includePast=true` Admin) | List upcoming active events |
| `GET` | `/api/events/search` | Authenticated | Filter upcoming active events |
| `POST` | `/api/events` | Admin | Create an event |
| `PUT` | `/api/events/:id` | Admin | Update event details / reschedule |
| `POST` | `/api/events/:id/add-seats` | Admin | Atomically add seats (`1..100000`) |
| `DELETE` | `/api/events/:id` | Admin | Hard-delete (0 bookings) or cancel |
| `POST` | `/api/events/:id/book` | Authenticated | Book `1..200` tickets |
| `GET` | `/api/bookings/me` | Authenticated | List current user's bookings |
| `POST` | `/api/bookings/:id/cancel` | Booking Owner | Cancel before event start |

---

## Test Report

All suites were run against the latest codebase with **zero failures**:

| Suite | Command | Scope | Result |
| --- | --- | --- | --- |
| Backend Unit | `cd backend && npm test` | DTO validation, guards, CORS, auth service | **13/13 suites, 131/131 tests passed** |
| Backend E2E | `cd backend && npm run test:e2e` | Real PostgreSQL (`neondb_test`), RBAC, transactions, concurrency | **14/14 suites, 149/149 tests passed** |
| Frontend Unit | `cd frontend && npm test` | API client, formatters, AuthContext, Layout, all pages | **11/11 files, 49/49 tests passed** |
| Playwright E2E | `cd frontend && npm run test:e2e` | Full-stack browser flows (`E2E-1` to `E2E-22`, 375px mobile, concurrency) | **21/21 tests passed** |
| Lint & Build | `npm run lint && npm run build` | Backend (`oxlint` + `nest build`) & Frontend (`oxlint` + `tsc -b && vite build`) | **0 errors** |

---

## Screenshots

### Upcoming Events, Search & Booking (`/events`)
![Upcoming Events, Search and Booking](docs/screenshots/upcoming-events.png)

### My Bookings & Cancellation (`/bookings`)
![My Bookings and Cancellation](docs/screenshots/my-bookings.png)

### Admin Event Management (`/admin/events`)
![Admin Event Management](docs/screenshots/admin-events.png)

---

## My AI Usage

### AI Tools Used
- **Google Antigravity (Gemini)** — used as an interactive pair-programming assistant throughout backend, frontend, database, and testing increments.

### How AI Was Used
- **Architecture & Requirement Clarification:** Refined ambiguities around event listing cutoffs (`dateTime >= now`), `includePast` admin restrictions, hybrid delete/cancel behavior, integer paise currency representation, and locking strategies (`SELECT ... FOR UPDATE` with `Event -> Booking` ordering).
- **Strict TDD (`Red -> Green -> Refactor`):** Generated failing test plans and test suites first (Jest/Supertest against real `neondb_test`, Vitest + React Testing Library, and Playwright E2E specs), verified meaningful failures before implementing production code, and then implemented the minimum code to pass.
- **Reviews, Security & Performance Audits:** Audited transaction isolation (catching Read Committed snapshot pitfalls when combining `FOR UPDATE` with subqueries), frontend security (JWT expiry validation, centralized `401` logout, open-redirect prevention, `5xx` error sanitization), and bundle splitting (`React.lazy` routes).
- **Refactoring & Co-authorship:** Extracted shared DTO transforms, Prisma error/transaction helpers, and maintained `Co-authored-by: Gemini <gemini-code-assist@google.com>` trailers across AI-assisted commits, with raw conversation logs preserved in `prompts/`.

### Reflection on Workflow Impact
Using AI inside a strict `Red -> Green -> Refactor` loop sped up boilerplate, test-case enumeration, and edge-case discovery (such as concurrent booking/cancellation races, PostgreSQL `Int4` bounds, and mobile horizontal overflow checks) while keeping human review gates in place before every commit, schema decision, and security boundary.
