import http from "node:http";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { ObjectId } from "mongodb";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { setDbForTesting } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { setAiRunnerForTesting } from "../src/modules/ai/ai.service.js";
import { InMemoryDb } from "./helpers/mock-mongo.js";

describe("Security Hardening Regression Tests", () => {
  const app = createApp();
  let mockDb: InMemoryDb;
  let jwksServer: http.Server;
  let privateKey: CryptoKey;
  let publicJwk: Record<string, unknown>;

  const customerId = new ObjectId();
  const suspendedManagerId = new ObjectId();
  const adminObjId = new ObjectId();
  const adminCustomId = "better-auth-admin-uid";

  async function signToken(sub: string) {
    return new SignJWT({ sub })
      .setProtectedHeader({ alg: "EdDSA", kid: "sec-test-key" })
      .setIssuedAt()
      .setIssuer(env.BETTER_AUTH_ISSUER)
      .setAudience(env.BETTER_AUTH_AUDIENCE)
      .setExpirationTime("15m")
      .sign(privateKey);
  }

  beforeAll(async () => {
    const pair = await generateKeyPair("EdDSA");
    privateKey = pair.privateKey;
    publicJwk = {
      ...(await exportJWK(pair.publicKey)),
      kid: "sec-test-key",
      alg: "EdDSA",
      use: "sig",
    };

    jwksServer = http.createServer((req, res) => {
      if (req.url === "/api/auth/jwks") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ keys: [publicJwk] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) =>
      jwksServer.listen(0, "127.0.0.1", () => resolve())
    );
    const addr = jwksServer.address();
    if (addr && typeof addr !== "string") {
      env.BETTER_AUTH_JWKS_URL = `http://127.0.0.1:${addr.port}/api/auth/jwks`;
    }
  });

  afterAll(async () => {
    setDbForTesting(null);
    setAiRunnerForTesting(null);
    await new Promise<void>((resolve) => jwksServer.close(() => resolve()));
  });

  beforeEach(async () => {
    mockDb = new InMemoryDb();
    setDbForTesting(mockDb.asMongoDb());
    setAiRunnerForTesting(null);

    await mockDb.collection("user").insertMany([
      {
        _id: customerId,
        id: customerId.toString(),
        name: "Cust User",
        email: "cust@sec.test",
        role: "customer",
        status: "active",
      },
      {
        _id: suspendedManagerId,
        id: suspendedManagerId.toString(),
        name: "Suspended Mgr",
        email: "smgr@sec.test",
        role: "manager",
        status: "suspended",
      },
      {
        _id: adminObjId,
        id: adminCustomId,
        name: "Admin User",
        email: "admin@sec.test",
        role: "admin",
        status: "active",
      },
    ]);
  });

  it("scopes strict CSP to JSON API routes and disables it only on payment callbacks", async () => {
    const health = await request(app).get("/api/health");
    expect(health.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(health.headers["content-security-policy"]).toContain("frame-ancestors 'none'");

    const callback = await request(app)
      .post("/api/payments/cancel")
      .type("form")
      .send({ tran_id: "TXN-MISSING" });
    expect(callback.status).toBe(303);
    expect(callback.headers["content-security-policy"]).toBeUndefined();
  });

  it("escapes regex metacharacters in admin audit log action filter", async () => {
    await mockDb.collection("audit_logs").insertOne({
      actorId: adminCustomId,
      actorRole: "admin",
      action: "USER_ROLE_UPDATED",
      targetType: "user",
      targetId: customerId.toString(),
      createdAt: new Date(),
    });

    const adminToken = await signToken(adminCustomId);
    const res = await request(app)
      .get("/api/admin/audit-logs?action=.*(")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.items).toHaveLength(0);
  });

  it("strips gatewayResponse from customer payment history", async () => {
    await mockDb.collection("payments").insertOne({
      bookingId: new ObjectId(),
      bookingCode: "CAT-2026-SEC1",
      customerId: customerId.toString(),
      managerId: suspendedManagerId.toString(),
      tranId: "TXN-SEC-1",
      amount: 5000,
      currency: "BDT",
      provider: "sslcommerz",
      status: "paid",
      gatewayResponse: { internal_risk: "secret", bank_trace: "xyz" },
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const token = await signToken(customerId.toString());
    const res = await request(app)
      .get("/api/payments/my")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0].gatewayResponse).toBeUndefined();
  });

  it("prevents customers from modifying business profile fields", async () => {
    const token = await signToken(customerId.toString());
    const res = await request(app)
      .patch("/api/users/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Updated Name", businessName: "Spoofed Catering" });

    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe("Updated Name");
    expect(res.body.data.businessName).toBe("");
  });

  it("uses user.id over _id for admin support notifications and blocks suspended managers", async () => {
    const custToken = await signToken(customerId.toString());
    const created = await request(app)
      .post("/api/support/tickets")
      .set("Authorization", `Bearer ${custToken}`)
      .send({
        subject: "Late setup complaint",
        description: "The catering setup arrived 30 minutes behind schedule.",
        category: "complaint",
      });

    expect(created.status).toBe(201);
    const notes = await mockDb.collection("notifications").find({}).toArray();
    expect(notes).toHaveLength(1);
    expect(notes[0].recipientId).toBe(adminCustomId);

    const adminToken = await signToken(adminCustomId);
    const assignRes = await request(app)
      .patch(`/api/support/admin/tickets/${created.body.data._id}/assign`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        managerId: suspendedManagerId.toString(),
        managerReplyTarget: "admin",
      });

    expect(assignRes.status).toBe(404);
  });

  it("omits coverImage from Gemini prompt while preserving it in API response", async () => {
    const pkgId = new ObjectId();
    const catId = new ObjectId();
    await mockDb.collection("categories").insertOne({
      _id: catId,
      name: "Corporate",
      slug: "corporate",
      description: "Office events",
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await mockDb.collection("packages").insertOne({
      _id: pkgId,
      managerId: suspendedManagerId.toString(),
      categoryId: catId,
      title: "Boardroom Lunch",
      slug: "boardroom-lunch",
      description: "Corporate lunch boxes",
      coverImage: "https://res.cloudinary.com/demo/image/upload/sample.jpg",
      galleryImages: [],
      pricePerPerson: 600,
      minGuests: 10,
      maxGuests: 200,
      eventTypes: ["corporate"],
      dietaryTags: ["halal"],
      menuItems: [],
      status: "published",
      ratingAverage: 4.8,
      ratingCount: 2,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    let capturedPrompt = "";
    setAiRunnerForTesting({
      async generateRecommendation({ prompt }) {
        capturedPrompt = prompt;
        return {
          reply: "Here is a matching package.",
          recommendedIds: [pkgId.toString()],
          followUpSuggestions: [],
        };
      },
    });

    const res = await request(app)
      .post("/api/ai/recommend")
      .send({ message: "Need corporate lunch for 20 guests" });

    expect(res.status).toBe(200);
    expect(capturedPrompt).not.toContain("coverImage");
    expect(res.body.data.recommendedPackages[0].coverImage).toContain("cloudinary.com");
  });
});
