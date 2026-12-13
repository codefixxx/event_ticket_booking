# Design Decisions & Requirements Specification

Locked-in design decisions for the **Incubyte Event Ticket Booking System** assessment, derived from the assessment PDF and explicit user approvals.

---

## 1. Chosen Stack

- **Backend:** NestJS + TypeScript
- **Database:** PostgreSQL + Prisma
- **Frontend:** React + TypeScript + Tailwind CSS
- **Backend Tests:** Jest + Supertest
- **Frontend Tests:** Vitest + React Testing Library
- **End-to-End Tests:** Playwright (selected flows)

---

## 2. Authentication & Authorization

- **Token Protection (PDF Explicit):** All `/api/events*` and `/api/bookings*` endpoints require a valid JWT (`Authorization: Bearer <token>`).
- **Registration (`POST /api/auth/register`):**
  - Accepts `name`, `email`, and `password`.
  - Normalizes `email` (`trim` + `lowercase`); enforces uniqueness in PostgreSQL.
  - Hashes password before storage; never returns `passwordHash`.
  - Public registration **always** assigns role `USER` (any client-supplied `role` is rejected/ignored).
- **Login (`POST /api/auth/login`):**
  - Accepts `email` and `password`; returns JWT and safe user info.
- **Admin Provisioning:**
  - Created via an idempotent Prisma seed script using environment-provided credentials.
- **Roles:** `USER`, `ADMIN`.

---

## 3. Event Model & Operations

### Fields
- `id`: Unique identifier
- `eventCode`: Unique string across all events (`@unique`)
- `name`: Event name
- `venue`: Venue name
- `category`: Enum — `CONCERT`, `CONFERENCE`, `SPORTS`, `THEATRE`, `OTHER`
- `dateTime`: Event start date and time
- `ticketPrice`: Ticket price (stored safely, e.g., `Decimal` or integer minor units)
- `totalSeats`: Total seat capacity (`>= 0`)
- `seatsAvailable`: Remaining available seats (`0 <= seatsAvailable <= totalSeats`)
- `status`: `ACTIVE` or `CANCELLED` (default `ACTIVE`)

### Reschedule Audit Trail (`EventChangeHistory`)
- `id`: Unique identifier
- `eventId`: Event reference (`onDelete: Cascade` if a 0-booking event is hard-deleted)
- `previousDateTime`: Prior `dateTime` before reschedule
- `newDateTime`: Updated `dateTime`
- `changedBy`: Admin user ID who performed the reschedule
- `changedAt`: Timestamp of the change

### Endpoints & Rules
- `POST /api/events` (**Admin only**):
  - Creates an event; `dateTime` must be in the future; `seatsAvailable >= 0`.
  - Rejects duplicate `eventCode` with a clear error (`409 Conflict`).
- `GET /api/events` (**Protected — Authenticated**):
  - Returns upcoming events (`dateTime >= now`) by default.
  - Supports `?includePast=true` **only for `ADMIN`** (`403 Forbidden` if requested by `USER`).
- `GET /api/events/search` (**Protected — Authenticated**):
  - Filters by `name` (partial, case-insensitive), `venue` (partial, case-insensitive), `category` (exact enum match), date range, and price range.
  - Combines active filters with `AND` semantics.
  - Returns upcoming events by default.
  - Rejects invalid ranges (`from > to`, `minPrice > maxPrice`, negative prices) with `400 Bad Request`.
- `PUT /api/events/:id` (**Admin only**):
  - Partial updates allowed (explicitly documented); `seatsAvailable` is **not** allowed in `PUT` (seat changes happen via `book`, `cancel`, and `add-seats`).
  - Rejects duplicate `eventCode` belonging to another event (`409 Conflict`).
  - Allows `ticketPrice` updates; existing bookings keep their snapshotted `totalPrice` (always use `booking.totalPrice` for historical booking prices).
  - Allows `dateTime` rescheduling even when confirmed bookings exist, **provided the new `dateTime` is in the future**; records an `EventChangeHistory` entry (`previousDateTime`, `newDateTime`, `changedBy`, `changedAt`) atomically when `dateTime` changes.
- `DELETE /api/events/:id` (**Admin only**):
  - **Hybrid delete/cancel:** If `0` bookings exist, hard-deletes the event. If any bookings exist, executes in a transaction: marks the event `CANCELLED` (hidden from regular upcoming/search listings and unbookable, keeping `eventCode` reserved) and atomically marks all `CONFIRMED` bookings as `CANCELLED` (restoring `seatsAvailable` and preserving `booking.totalPrice` history).
- `POST /api/events/:id/add-seats` (**Admin only**):
  - Payload `{ "seats": <positive integer >= 1> }`; rejected if the event is already in the past.
  - Atomically increments both `totalSeats` and `seatsAvailable`.

---

## 4. Booking Model & Business Rules

### Fields
- `id`: Unique identifier
- `userId`: User reference
- `eventId`: Event reference
- `tickets`: Whole number `>= 1`
- `totalPrice`: Snapshot of `event.ticketPrice * tickets` at the time of booking
- `bookedAt` (or `createdAt`): Date and time of booking
- `status`: `CONFIRMED` or `CANCELLED`

### Endpoints & Invariants
- `POST /api/events/:id/book` (**Protected — Authenticated**):
  - `tickets` must be a whole number `>= 1` and `<= 200` (enforced by `CreateBookingDto` and PostgreSQL `chk_booking_tickets_bounds`), and `<= seatsAvailable`.
  - Cannot book an event whose `dateTime` has already passed.
  - Executes inside a database transaction with concurrency protection (e.g., conditional atomic update `seatsAvailable >= tickets` / row lock) so concurrent requests cannot oversell seats.
  - Decrements `seatsAvailable` by `tickets` and stores `totalPrice` snapshot.
  - **INT4 Overflow Mitigation (Resolved):** `ticketPricePaise <= 10,000,000` × `totalSeats <= 100,000` can exceed `INT4_MAX` (`2,147,483,647`), so per-booking `tickets` is capped at `<= 200` in both `CreateBookingDto` (`@Max(200)`) and PostgreSQL `chk_booking_tickets_bounds` (max `totalPricePaise` = `2,000,000,000 < INT4_MAX`).
- `GET /api/bookings/me` (**Protected — Authenticated**):
  - Returns all bookings for the logged-in user.
- `POST /api/bookings/:id/cancel` (**Protected — Booking owner only**):
  - Only the user who created the booking may cancel it (`403 Forbidden` otherwise, including for other users or Admins).
  - Only allowed before the event starts (`event.dateTime > now`, using the event's current/rescheduled `dateTime`).
  - Cannot cancel an already-cancelled booking (`400`/`409`).
  - Executes atomically in a transaction: transitions `status` from `CONFIRMED` -> `CANCELLED` and returns `tickets` to `event.seatsAvailable`, preserving the booking record.

---

## 5. Frontend Screens & Flows

- **Auth:** Registration and Login forms (shown to unauthenticated users).
- **Upcoming Events Dashboard:** Lists upcoming events with search/filter controls (`name`, `venue`, `category`, date range, price range).
- **Booking Action:** `"Book"` button per event with ticket count selector; disabled when sold out (`seatsAvailable === 0`) or event has already started.
- **My Bookings:** Lists logged-in user's bookings with status, total price, and `"Cancel"` button for cancellable (`CONFIRMED` + future event) bookings.
- **Admin UI:** Forms/controls for `ADMIN` users to view all/past events, add, update, and delete events, and add seats.

---

## 6. Process & Deliverables

- **TDD:** Red-Green-Refactor cycle with meaningful **RED** before implementation and **GREEN** after, reflected clearly in Git commit history (especially for backend logic).
- **Test Report:** `test-report.md` at repo root with genuine post-edit test execution results and coverage.
- **AI Transparency:**
  - `Co-authored-by: Gemini <gemini-code-assist@google.com>` after two empty lines on AI-assisted commits.
  - `README.md` with setup/run instructions, screenshots, and `"My AI Usage"` section.
  - Raw, unedited AI chat logs in `prompts/`.
- **Local Assessment PDF:** Kept in `assessment/` (ignored via `.gitignore`, original PDF unmodified).
