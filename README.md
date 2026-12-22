# CaterPro Server (`caterpro-server`)

Express.js + TypeScript + MongoDB Atlas REST API for the **CaterPro** multi-vendor catering marketplace.

## Tech Stack
- **Runtime & Framework:** Node.js, Express 5, TypeScript
- **Database:** MongoDB Atlas (`mongodb` native driver + aggregation pipelines)
- **Auth Verification:** BetterAuth JWKS verification via `jose` + live MongoDB role/status checks
- **Payments:** SSLCommerz (server-side validation & duplicate payment protection)
- **AI Assistant:** Google Gemini (`@google/genai`) grounded in published MongoDB packages
- **Media:** Cloudinary signed upload signatures
- **Security:** `helmet`, strict CORS allowlist, `express-rate-limit`, Zod validation, audit logging

## Setup
1. Copy `.env.example` to `.env` and fill in your MongoDB Atlas, BetterAuth, SSLCommerz, Gemini, and Cloudinary credentials.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run development server:
   ```bash
   npm run dev
   ```
4. Verify types, build, and tests:
   ```bash
   npm run typecheck
   npm run build
   npm test
   ```
