# CaterPro – Catering Service Management Platform API (`caterpro-server`)

## Purpose
**CaterPro Server** is the modular Express.js + TypeScript + MongoDB Atlas REST API powering **CaterPro – Catering Service Management Platform**. It provides server-authoritative package pricing, immutable booking snapshots, strict booking lifecycle state transitions, BetterAuth EdDSA JWKS verification with live MongoDB role/suspension checks, post-completion full payment processing and server-side validation via **SSLCommerz**, role-scoped MongoDB aggregation analytics, administrative audit logging, signed Cloudinary upload authorization, and grounded **Gemini** AI catering recommendations.

## Live URLs
- **Live Backend API (Render):** https://caterpro-server-iut4.onrender.com
- **Live Health Endpoint:** https://caterpro-server-iut4.onrender.com/api/health
- **Live Frontend Application (Vercel):** https://caterpro23.vercel.app

## Key Features
- **JWKS JWT Verification & RBAC:** Verifies BetterAuth Ed25519 JWTs (`jose`), validates `iss`, `aud`, `exp`, and active `session` (`sid`), enforces live `customer` / `manager` / `admin` roles and `suspended` status from MongoDB, and verifies resource ownership inside every service.
- **Categories, Packages & Embedded Menus:** Admin-managed catering categories, manager-owned packages with embedded course menu items, and MongoDB-powered search, category/price/dietary filtering, sorting, and pagination.
- **Booking & Event Lifecycle Engine:** Enforces `Pending → Confirmed → Preparation → In Progress → Completed` (plus `Pending → Rejected` and customer-only `Pending → Cancelled`), calculates `totalAmount = pricePerPerson * guestCount` exclusively on the backend, and stores immutable `packageSnapshot` documents.
- **SSLCommerz Full-Payment Integration:** Blocks payments prior to `Completed` status, initiates and server-validates BDT transactions through `sslcommerz-lts`, prevents duplicate paid bookings via a MongoDB partial unique index (`unique_paid_booking_payment`), and supports safe retries after failed attempts.
- **Verified Customer Reviews & Notifications:** Restricts reviews to completed customer bookings (one review per booking) with live package rating aggregation and automated in-app notifications.
- **MongoDB Aggregation Analytics & Audit Logs:** Dedicated aggregation pipelines for Customer, Catering Manager, and Admin dashboards, plus immutable `audit_logs` for sensitive administrative actions.
- **Grounded CaterPro AI Assistant:** Queries live published packages from MongoDB and uses `@google/genai` (`gemini-helium`) with structured JSON schemas so prices and availability are never fabricated.

## NPM Packages Used

### Production Dependencies
| Package | Purpose |
| :--- | :--- |
| `express` (`^5.3.0`) | Modular HTTP routing and middleware pipeline |
| `mongodb` (`^8.0.0`) | Official MongoDB Node.js driver, indexes, and aggregation pipelines |
| `jose` (`^6.3.1`) | Remote JWKS EdDSA/RS256/ES256 JWT signature and claim verification |
| `zod` (`^4.6.7`) | Request body, URL, and environment schema validation |
| `sslcommerz-lts` (`^1.2.0`) | Official SSLCommerz payment initialization and order validation SDK |
| `@google/genai` (`^3.12.0`) | Google Gemini Interactions API SDK for grounded catering recommendations |
| `cloudinary` (`^2.12.0`) | Server-side signed upload signature generation with folder-level RBAC |
| `helmet` (`^9.0.0`) | HTTP security headers (`CSP`, `HSTS`, `nosniff`, `X-Frame-Options`) |
| `cors` (`^2.8.6`) | Strict origin allowlist CORS enforcement |
| `express-rate-limit` (`^8.7.6`) | Global API, AI assistant, and payment initiation rate limiting |
| `morgan` (`^1.12.1`) | HTTP request logging |
| `dotenv` (`^18.0.10`) | Environment variable configuration |
| `typescript` & `@types/*` | Production TypeScript compilation (`tsc`) on cloud builds |

### Development & Test Dependencies
| Package | Purpose |
| :--- | :--- |
| `vitest` (`^5.1.2`) | Unit, integration, and security regression test runner |
| `supertest` & `@types/supertest` | In-process HTTP endpoint testing |
| `tsx` (`^4.23.16`) | TypeScript dev watcher and database seed runner (`npm run seed`) |

## Environment Setup & Local Development

1. Copy `.env.example` to `.env` and configure `MONGODB_URI`, `CORS_ORIGINS`, `BETTER_AUTH_*`, `SSLCOMMERZ_*`, `GEMINI_API_KEY`, and `CLOUDINARY_*`.
2. Install dependencies and start the development server:
   ```bash
   npm install
   npm run dev
   ```
3. Optional — seed initial categories and published catering packages:
   ```bash
   npm run seed
   ```
4. Verify TypeScript, build, and automated test suites:
   ```bash
   npm run typecheck
   npm run build
   npm test
   ```
