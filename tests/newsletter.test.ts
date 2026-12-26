import http from "node:http";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { ObjectId } from "mongodb";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { setDbForTesting } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { InMemoryDb } from "./helpers/mock-mongo.js";

describe("Newsletter Subscription & Admin Management", () => {
  const app = createApp();
  let mockDb: InMemoryDb;
  let jwksServer: http.Server;
  let privateKey: CryptoKey;
  let publicJwk: Record<string, unknown>;

  const customerId = new ObjectId();
  const adminId = new ObjectId();

  async function signToken(sub: string) {
    return new SignJWT({ sub })
      .setProtectedHeader({ alg: "EdDSA", kid: "newsletter-test-key" })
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
      kid: "newsletter-test-key",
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
    await new Promise<void>((resolve) => jwksServer.close(() => resolve()));
  });

  beforeEach(async () => {
    mockDb = new InMemoryDb();
    setDbForTesting(mockDb as never);

    await mockDb.collection("user").insertMany([
      {
        _id: customerId,
        id: customerId.toString(),
        name: "Guest Customer",
        email: "guest@example.com",
        role: "customer",
        status: "active",
      },
      {
        _id: adminId,
        id: adminId.toString(),
        name: "Platform Admin",
        email: "admin@example.com",
        role: "admin",
        status: "active",
      },
    ]);
  });

  it("allows public newsletter signup, normalizes email, deduplicates, and notifies admins", async () => {
    const first = await request(app)
      .post("/api/newsletter/subscribe")
      .send({ email: "  EventHost@Example.COM ", source: "footer" });

    expect(first.status).toBe(201);
    expect(first.body.success).toBe(true);
    expect(first.body.data.subscribed).toBe(true);
    expect(first.body.data.alreadySubscribed).toBe(false);
    // Public signup endpoint must not leak MongoDB document IDs or timestamps
    expect(first.body.data.subscriber).toBeUndefined();

    const stored = await mockDb
      .collection("newsletter_subscribers")
      .findOne({ email: "eventhost@example.com" });
    expect(stored).toBeTruthy();

    const notifications = await mockDb.collection("notifications").find({}).toArray();
    expect(notifications).toHaveLength(1);
    expect(notifications[0].recipientId).toBe(adminId.toString());
    expect(notifications[0].type).toBe("newsletter_subscribed");
    expect(notifications[0].link).toBe("/dashboard/admin/newsletter");

    const dup = await request(app)
      .post("/api/newsletter/subscribe")
      .send({ email: "eventhost@example.com" });

    expect(dup.status).toBe(200);
    expect(dup.body.data.alreadySubscribed).toBe(true);

    // Duplicate active signup does not spam admin notifications
    const notificationsAfterDup = await mockDb.collection("notifications").find({}).toArray();
    expect(notificationsAfterDup).toHaveLength(1);
  });

  it("rejects invalid emails and restricts admin endpoints to admins only", async () => {
    const bad = await request(app)
      .post("/api/newsletter/subscribe")
      .send({ email: "not-an-email" });
    expect(bad.status).toBe(400);

    const customerToken = await signToken(customerId.toString());
    const unauth = await request(app).get("/api/admin/newsletter");
    expect(unauth.status).toBe(401);

    const forbidden = await request(app)
      .get("/api/admin/newsletter")
      .set("Authorization", `Bearer ${customerToken}`);
    expect(forbidden.status).toBe(403);
  });

  it("lets admin list, filter, unsubscribe, reactivate, and delete subscribers with audit logs", async () => {
    await request(app)
      .post("/api/newsletter/subscribe")
      .send({ email: "wedding@example.com", source: "footer" });
    await request(app)
      .post("/api/newsletter/subscribe")
      .send({ email: "corp@example.com", source: "footer" });

    const adminToken = await signToken(adminId.toString());

    const listRes = await request(app)
      .get("/api/admin/newsletter")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.counts).toEqual({
      total: 2,
      active: 2,
      unsubscribed: 0,
    });

    const target = listRes.body.data.items.find(
      (item: { email: string }) => item.email === "wedding@example.com"
    );
    expect(target).toBeTruthy();

    // Unsubscribe via admin
    const unsubRes = await request(app)
      .patch(`/api/admin/newsletter/${target._id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "unsubscribed" });
    expect(unsubRes.status).toBe(200);
    expect(unsubRes.body.data.status).toBe("unsubscribed");

    // Search filtered
    const searchRes = await request(app)
      .get("/api/admin/newsletter?status=unsubscribed&search=wedding")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.items).toHaveLength(1);

    // Re-subscribe from footer reactivates existing record
    const resubRes = await request(app)
      .post("/api/newsletter/subscribe")
      .send({ email: "wedding@example.com", source: "footer" });
    expect(resubRes.status).toBe(201);
    expect(resubRes.body.data.reactivated).toBe(true);
    expect(resubRes.body.data.subscribed).toBe(true);
    const reactivated = await mockDb
      .collection("newsletter_subscribers")
      .findOne({ email: "wedding@example.com" });
    expect(reactivated?.status).toBe("active");

    // Delete via admin
    const delRes = await request(app)
      .delete(`/api/admin/newsletter/${target._id}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deleted).toBe(true);

    const logs = await mockDb.collection("audit_logs").find({}).toArray();
    expect(logs.map((l) => l.action)).toEqual(
      expect.arrayContaining(["newsletter.status_updated", "newsletter.deleted"])
    );
  });
});
