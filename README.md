# CaterPro – Catering Service Management Platform API (`caterpro-server`)

## Purpose
**CaterPro Server** is the modular Express.js + TypeScript + MongoDB Atlas REST API powering **CaterPro – Catering Service Management Platform**. It serves as the single source of truth for authentication verification, package pricing, immutable booking snapshots, strict booking lifecycle transitions, post-completion full payment verification via **SSLCommerz**, grounded **Gemini** AI recommendations, support ticket & complaint escalation, newsletter subscriber management, role-scoped MongoDB aggregation analytics, and administrative audit logs.

## Live URLs & Repositories
- **Live Backend API (Render):** https://caterpro-server-iut4.onrender.com
- **Live Health Endpoint:** https://caterpro-server-iut4.onrender.com/api/health
- **Live Frontend Application (Vercel):** https://caterpro23.vercel.app
- **Server Repository:** https://github.com/umaer-islam/caterpro-server
- **Client Repository:** https://github.com/umaer-islam/caterpro-client

---

## Features by User Role (Ordered Critical → Useful)

### 1. Public / Guest Endpoints
1. **[Critical] Live Catalog Search, Filtering, Sorting & Pagination (`/api/packages`)** — MongoDB-backed keyword search, category filter, min/max price range, dietary/event filters, price & rating sort, and server pagination.
2. **[Critical] Package Details & Custom Slugs (`/api/packages/:id`)** — Resolves published packages by ObjectId or manager-defined slug alongside embedded menu items and recent verified reviews.
3. **[High] Grounded CaterPro AI Assistant (`/api/ai/recommend`)** — Queries real published MongoDB packages and calls Google Gemini (`@google/genai`, free-tier compatible default) with structured output rules so prices and availability are never fabricated; rate-limited per IP.
4. **[Medium] Categories & Recent Reviews (`/api/categories`, `/api/reviews/recent`, `/api/reviews/package/:id`)** — Serves active catering categories and verified customer review history.
5. **[Useful] Newsletter Signup (`/api/newsletter/subscribe`)** — Rate-limited public endpoint that validates and normalizes email addresses, deduplicates active subscribers, reactivates previously unsubscribed addresses, and notifies active Admins.
6. **[Useful] Service & Database Health (`/`, `/api/health`)** — Verifies live Express runtime and MongoDB Atlas ping connectivity.

### 2. Customer Endpoints (`customer`)
1. **[Critical] BetterAuth JWKS Verification & Ownership Enforcement** — Verifies Ed25519 JWTs (`jose`) against `BETTER_AUTH_JWKS_URL`, checks `iss`/`aud`/`exp`/active `session`, fetches live role and `suspended` status from MongoDB, and enforces customer ownership on every resource.
2. **[Critical] Server-Authoritative Booking Creation (`POST /api/bookings`)** — Validates `minGuests`/`maxGuests`, calculates `totalAmount = pricePerPerson * guestCount` exclusively on the backend, and stores an immutable `packageSnapshot`.
3. **[Critical] Post-Completion Full Payment & Validation (`/api/payments/init`, `/my`, callbacks)** — Blocks payment before `Completed` status, initiates SSLCommerz sessions (`sslcommerz-lts`), validates responses server-side, prevents duplicate paid transactions via MongoDB partial unique index (`unique_paid_booking_payment`), skips JSON-API CORS strictly on gateway `POST` callbacks, and redirects via `303 See Other`.
4. **[High] Booking Lifecycle Tracking & Pending Cancellation (`/api/bookings/my`, `/:id`, `/:id/status`)** — Lists personal bookings and allows cancellation strictly while status is `Pending`.
5. **[High] Verified Customer Reviews (`POST /api/reviews`)** — Allows one review per completed booking and recalculates package `ratingAverage` and `ratingCount`.
6. **[High] Support Tickets (`/api/support/tickets`, `/tickets/my`, `/tickets/:id/reply`)** — Creates categorized tickets/complaints and receives Admin replies (plus Manager replies when routed to `customer`).
7. **[High] Become a Catering Manager Application (`/api/manager-applications`, `/me`)** — Submits structured business applications (enforcing one pending application per user via partial unique index) and notifies active Admins.
8. **[Medium] In-App Notifications (`/api/notifications`, `/:id/read`, `/read-all`)** — Persistent unread notifications polled live by the frontend for sound, toast, and favicon badge alerts.
9. **[Medium] Customer Analytics (`/api/analytics/customer`)** — MongoDB aggregation stats for total bookings, status counts, and total verified payments.
10. **[Useful] Profile & Signed Cloudinary Uploads (`/api/users/me`, `/api/uploads/signature`)** — Updates customer profile fields and generates short-lived signed upload signatures scoped by role/folder.

### 3. Catering Manager Endpoints (`manager`)
1. **[Critical] Manager Package & Embedded Menu CRUD (`/api/packages`, `/manager/mine`, `/:id`)** — Creates, updates, publishes/archives, and safely deletes own packages with custom slugs and embedded menu items per course.
2. **[Critical] Booking Decisions & Event Progression (`/api/bookings/manager`, `/:id/status`)** — Enforces strict transitions: `Pending → Confirmed` / `Rejected` and `Confirmed → Preparation → In Progress → Completed`. Blocks price tampering and manual `Paid` overrides.
3. **[Critical] Verified Revenue & Payment Ledger (`/api/payments/manager`)** — Read-only view of SSLCommerz-verified transactions tied strictly to the manager's bookings.
4. **[High] Manager Analytics Aggregation (`/api/analytics/manager`)** — MongoDB pipelines returning monthly verified revenue, booking status distribution, awaiting payment balance, and top-performing packages.
5. **[High] Support Tickets & Assigned Complaints (`/api/support/tickets/assigned`, `/:id/reply`)** — Handles customer complaints escalated by Admins and enforces reply visibility based on `managerReplyTarget` (`admin` vs `customer`).
6. **[Medium] Notifications & Signed Uploads (`/api/notifications`, `/api/uploads/signature`)** — Receives booking/payment/review/escalation notifications and generates Cloudinary upload signatures for package media.

### 4. Administrator Endpoints (`admin`)
1. **[Critical] User & Role Governance (`/api/admin/users`)** — Lists/searches all accounts, changes roles, and suspends/reactivates users (instantly revoking protected API access).
2. **[Critical] Manager Application Review (`/api/admin/manager-applications`, `/:id/review`)** — Approves (promoting user to `manager`) or rejects pending applications with an admin message, notification, and audit log entry.
3. **[Critical] Platform Bookings & Transactions (`/api/bookings/admin`, `/api/payments/admin`)** — Multi-filter platform-wide oversight across all bookings and SSLCommerz payment records.
4. **[Critical] Support Ticket & Complaint Escalation (`/api/support/admin/tickets`, `/:id/assign`, `/:id`)** — Filters all tickets, escalates customer complaints to a chosen Manager, sets `managerReplyTarget` (`admin` or `customer`), and updates status/priority.
5. **[Critical] Immutable Audit Logs (`/api/admin/audit-logs`)** — Records actor, role, action, target type/ID, details, IP, and timestamp across sensitive admin operations.
6. **[High] Category CRUD & Package Moderation (`/api/categories`, `/api/packages`)** — Manages platform catering categories and moderates package visibility globally.
7. **[High] Platform Analytics Aggregation (`/api/analytics/admin`)** — Global MongoDB aggregation metrics including users by role, packages by status, monthly revenue, booking status breakdown, and top packages leaderboard.
8. **[Medium] Newsletter Subscribers Management (`/api/admin/newsletter`, `/:id`)** — Lists/searches/filters subscribers with counts, toggles `active` / `unsubscribed`, and deletes subscribers with audit logging.

---

## Automated Test Suite
Verified with **Vitest + Supertest** against an in-memory MongoDB harness and local EdDSA JWKS server:
- **8/8 test files, 31/31 tests passing**
  - `tests/api-security.test.ts` — JWKS JWT verification, role & ownership guards
  - `tests/booking-lifecycle.test.ts` — server-side pricing, snapshots, state transitions
  - `tests/payment-rules.test.ts` — pay-after-completion & duplicate-payment protection
  - `tests/manager-applications.test.ts` — questionnaire submission & admin approval/rejection
  - `tests/support-tickets.test.ts` — ticket creation, escalation & reply target routing
  - `tests/newsletter.test.ts` — signup, deduplication, admin notifications, RBAC & CRUD
  - `tests/pentest-security.test.ts` — injection, escalation & security regression checks
  - `tests/audit-integration.test.ts` — SSLCommerz `303` callback redirects, CORS scoping & audit logs

---

## NPM Packages Used (`caterpro-server`)

### Production Dependencies
| Package | Version | Purpose |
| :--- | :--- | :--- |
| `express` | `^5.3.0` | Modular HTTP server, routing, and middleware pipeline |
| `mongodb` | `^8.0.0` | Official MongoDB driver, indexes, and aggregation pipelines |
| `jose` | `^6.3.1` | Remote JWKS EdDSA/RS256/ES256 JWT verification |
| `zod` | `^4.6.7` | Runtime validation for request bodies, query params, and env vars |
| `sslcommerz-lts` | `^1.2.0` | SSLCommerz payment session initialization and order validation |
| `@google/genai` | `^3.12.0` | Google Gemini API SDK for grounded catering recommendations |
| `cloudinary` | `^2.12.0` | Server-side signed upload signature generation with folder RBAC |
| `helmet` | `^9.0.0` | HTTP security headers (`crossOriginResourcePolicy: "cross-origin"`; CSP disabled on JSON API for gateway callbacks) |
| `cors` | `^2.8.6` | Strict origin allowlist CORS enforcement |
| `express-rate-limit` | `^8.7.6` | Rate limiting on global API, AI assistant, payment init, and newsletter signup |
| `morgan` | `^1.12.1` | HTTP request logging |
| `dotenv` | `^18.0.10` | Environment variable loader |
| `typescript` / `@types/*` | `^7.1.2` | TypeScript compilation (`tsc`) for production builds |

### Development & Test Dependencies
| Package | Version | Purpose |
| :--- | :--- | :--- |
| `vitest` | `^5.1.2` | Unit, integration, and security regression test runner |
| `supertest` / `@types/supertest` | `^7.3.2` / `^7.2.1` | In-process HTTP endpoint testing |
| `tsx` | `^4.23.16` | TypeScript watch dev server and seed script runner |

---

## Local Development & Verification

1. Copy `.env.example` to `.env` and configure `MONGODB_URI`, `CORS_ORIGINS`, `BETTER_AUTH_*`, `SSLCOMMERZ_*`, `GEMINI_API_KEY`, and `CLOUDINARY_*`.
2. Install and run locally:
   ```bash
   npm install
   npm run dev
   ```
3. Optional — seed initial categories and catering packages:
   ```bash
   npm run seed
   ```
4. Typecheck, build, and run tests:
   ```bash
   npm run typecheck
   npm run build
   npm test
   ```
