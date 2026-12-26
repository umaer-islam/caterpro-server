import type { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { ObjectId } from "mongodb";
import { getCollections, getDb } from "../config/db.js";
import { env } from "../config/env.js";
import type { UserRole, UserStatus } from "../types/models.js";
import { ForbiddenError, UnauthorizedError } from "../utils/errors.js";
import { isValidObjectId } from "../utils/ids.js";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  status: UserStatus;
  businessName?: string;
  phone?: string;
  image?: string | null;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
    }
  }
}

let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks() {
  if (!cachedJwks) {
    cachedJwks = createRemoteJWKSet(new URL(env.BETTER_AUTH_JWKS_URL));
  }
  return cachedJwks;
}

export type JwtVerifier = (token: string) => Promise<JWTPayload>;

let customVerifier: JwtVerifier | null = null;

export function setJwtVerifierForTesting(verifier: JwtVerifier | null): void {
  customVerifier = verifier;
}

export async function verifyJwtToken(token: string): Promise<JWTPayload> {
  if (customVerifier) {
    return customVerifier(token);
  }

  try {
    const { payload } = await jwtVerify(token, getJwks(), {
      issuer: env.BETTER_AUTH_ISSUER || undefined,
      audience: env.BETTER_AUTH_AUDIENCE || undefined,
      algorithms: ["EdDSA", "RS256", "ES256", "PS256"],
    });
    return payload;
  } catch (jwksError) {
    if (
      env.NODE_ENV !== "production" &&
      env.JWT_FALLBACK_SECRET &&
      env.JWT_FALLBACK_SECRET.length >= 16
    ) {
      const secret = new TextEncoder().encode(env.JWT_FALLBACK_SECRET);
      const { payload } = await jwtVerify(token, secret, {
        issuer: env.BETTER_AUTH_ISSUER || undefined,
        audience: env.BETTER_AUTH_AUDIENCE || undefined,
        algorithms: ["HS256"],
      });
      return payload;
    }
    throw jwksError;
  }
}

let warnedMissingSid = false;

async function resolveAuthenticatedUser(token: string): Promise<AuthenticatedUser> {
  const payload = await verifyJwtToken(token);
  const sub = typeof payload.sub === "string" ? payload.sub : undefined;
  const email = typeof payload.email === "string" ? payload.email : undefined;
  const sid = typeof payload.sid === "string" ? payload.sid : undefined;

  if (!sub && !email) {
    throw new UnauthorizedError("Invalid token subject");
  }

  if (sid) {
    const sessionFilters: Record<string, unknown>[] = [{ id: sid }];
    if (isValidObjectId(sid)) {
      sessionFilters.push({ _id: new ObjectId(sid) });
    }
    const sessionDoc = await getDb()
      .collection<{ expiresAt?: Date | string }>("session")
      .findOne({ $or: sessionFilters });

    if (
      !sessionDoc ||
      (sessionDoc.expiresAt && new Date(sessionDoc.expiresAt) <= new Date())
    ) {
      throw new UnauthorizedError("Session has been revoked or expired");
    }
  } else if (env.NODE_ENV === "production" && !warnedMissingSid) {
    warnedMissingSid = true;
    console.warn(
      "[auth warning] Verified JWT did not include a `sid` claim; session-revocation lookup was skipped."
    );
  }

  const { users } = getCollections();
  const queryFilters: Record<string, unknown>[] = [];

  if (sub) {
    queryFilters.push({ id: sub });
    if (isValidObjectId(sub)) {
      queryFilters.push({ _id: new ObjectId(sub) });
    }
  } else if (email) {
    // Only fall back to email matching when no immutable subject claim exists
    queryFilters.push({ email: email.toLowerCase() });
  }

  const userDoc = await users.findOne({ $or: queryFilters });
  if (!userDoc) {
    throw new UnauthorizedError("User account not found");
  }

  const status: UserStatus = userDoc.status === "suspended" ? "suspended" : "active";
  if (status === "suspended") {
    throw new ForbiddenError("Your account has been suspended");
  }

  const role: UserRole =
    userDoc.role === "admin" || userDoc.role === "manager" ? userDoc.role : "customer";

  return {
    id: userDoc.id ?? userDoc._id.toString(),
    email: userDoc.email,
    name: userDoc.name,
    role,
    status,
    businessName: userDoc.businessName,
    phone: userDoc.phone,
    image: userDoc.image,
  };
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
}

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw new UnauthorizedError("Missing Bearer authentication token");
    }
    req.authUser = await resolveAuthenticatedUser(token);
    next();
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      next(err);
      return;
    }
    next(new UnauthorizedError("Invalid or expired authentication token"));
  }
}

export async function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    next();
    return;
  }

  try {
    req.authUser = await resolveAuthenticatedUser(token);
  } catch {
    // Ignore invalid optional token on public routes
  }
  next();
}
