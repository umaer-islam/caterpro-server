import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  MONGODB_URI: z.string().default("mongodb://127.0.0.1:27017/caterpro"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),

  BETTER_AUTH_JWKS_URL: z.string().default("http://localhost:3000/api/auth/jwks"),
  BETTER_AUTH_ISSUER: z.string().default("http://localhost:3000"),
  BETTER_AUTH_AUDIENCE: z.string().default("http://localhost:3000"),
  JWT_FALLBACK_SECRET: z.string().default(""),

  SSLCOMMERZ_STORE_ID: z.string().trim().default(""),
  SSLCOMMERZ_STORE_PASSWD: z.string().trim().default(""),
  SSLCOMMERZ_IS_SANDBOX: z
    .string()
    .trim()
    .default("true")
    .transform((v) => v.toLowerCase() === "true"),
  SERVER_BASE_URL: z
    .string()
    .trim()
    .default("http://localhost:5000")
    .transform((v) => v.replace(/\/+$/, "")),
  CLIENT_BASE_URL: z
    .string()
    .trim()
    .default("http://localhost:3000")
    .transform((v) => v.replace(/\/+$/, "")),

  GEMINI_API_KEY: z.string().trim().default(""),
  GEMINI_MODEL: z.string().trim().default("gemini-helium"),

  CLOUDINARY_CLOUD_NAME: z.string().default(""),
  CLOUDINARY_API_KEY: z.string().default(""),
  CLOUDINARY_API_SECRET: z.string().default(""),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:", parsed.error.issues);
  process.exit(1);
}

if (parsed.data.NODE_ENV === "production" && !process.env.MONGODB_URI?.trim()) {
  console.error(
    "Missing required environment variable: MONGODB_URI must be set in production."
  );
  process.exit(1);
}

if (parsed.data.NODE_ENV === "production") {
  if (/localhost|127\.0\.0\.1/i.test(parsed.data.SERVER_BASE_URL)) {
    console.warn(
      "[env warning] SERVER_BASE_URL points to localhost in production — SSLCommerz callbacks will be blocked!"
    );
  }
  if (/localhost|127\.0\.0\.1/i.test(parsed.data.CLIENT_BASE_URL)) {
    console.warn(
      "[env warning] CLIENT_BASE_URL points to localhost in production — payment redirects will be blocked!"
    );
  }
  if (/localhost|127\.0\.0\.1/i.test(parsed.data.BETTER_AUTH_JWKS_URL)) {
    console.warn(
      "[env warning] BETTER_AUTH_JWKS_URL points to localhost in production — JWT verification will fail!"
    );
  }
  if (/localhost|127\.0\.0\.1/i.test(parsed.data.BETTER_AUTH_ISSUER)) {
    console.warn(
      "[env warning] BETTER_AUTH_ISSUER points to localhost in production — JWT issuer checks will fail!"
    );
  }
  if (/localhost|127\.0\.0\.1/i.test(parsed.data.BETTER_AUTH_AUDIENCE)) {
    console.warn(
      "[env warning] BETTER_AUTH_AUDIENCE points to localhost in production — JWT audience checks will fail!"
    );
  }
}

export const env = parsed.data;
