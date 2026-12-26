import http from "node:http";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { ObjectId } from "mongodb";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { setDbForTesting } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { InMemoryDb } from "./helpers/mock-mongo.js";

describe("Contact Inquiries & Manager Forwarding", () => {
  const app = createApp();
  let mockDb: InMemoryDb;
  let jwksServer: http.Server;
  let privateKey: CryptoKey;
  let publicJwk: Record<string, unknown>;

  const customerId = new ObjectId();
  const managerAId = new ObjectId();
  const managerBId = new ObjectId();
  const adminId = new ObjectId();

  async function signToken(sub: string) {
    return new SignJWT({ sub })
      .setProtectedHeader({ alg: "EdDSA", kid: "inquiry-test-key" })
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
      kid: "inquiry-test-key",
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
        _id: managerAId,
        id: managerAId.toString(),
        name: "Royal Kitchen",
        businessName: "Royal Kitchen BD",
        email: "royalkitchen@example.com",
        role: "manager",
        status: "active",
      },
      {
        _id: managerBId,
        id: managerBId.toString(),
        name: "Bistro Two",
        businessName: "Bistro Two",
        email: "bistrotwo@example.com",
        role: "manager",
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

  it("saves public contact inquiry, notifies only active admins, and leaks no internal ID", async () => {
    const res = await request(app).post("/api/inquiries").send({
      name: "  Amina Rahman  ",
      email: "  Amina@Example.COM ",
      topic: "booking",
      eventDate: "2027-01-15",
      guests: 180,
      message: "Looking for a wedding reception menu in Gulshan-2.",
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.submitted).toBe(true);
    expect(res.body.data.refCode).toMatch(/^CPQ-\d{6}$/);
    expect(res.body.data._id).toBeUndefined();

    const notifications = await mockDb.collection("notifications").find({}).toArray();
    expect(notifications).toHaveLength(1);
    expect(notifications[0].recipientId).toBe(adminId.toString());
    expect(notifications[0].type).toBe("contact_inquiry");
    expect(notifications[0].link).toBe("/dashboard/admin/inquiries");
  });

  it("restricts admin inbox strictly to admins and scopes assigned inquiries per manager", async () => {
    await request(app).post("/api/inquiries").send({
      name: "Lead One",
      email: "lead1@example.com",
      topic: "booking",
      guests: 120,
      message: "Corporate summit lunch inquiry for 120 attendees.",
    });

    const customerToken = await signToken(customerId.toString());
    const managerAToken = await signToken(managerAId.toString());
    const managerBToken = await signToken(managerBId.toString());
    const adminToken = await signToken(adminId.toString());

    expect((await request(app).get("/api/admin/inquiries")).status).toBe(401);
    expect(
      (
        await request(app)
          .get("/api/admin/inquiries")
          .set("Authorization", `Bearer ${customerToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get("/api/admin/inquiries")
          .set("Authorization", `Bearer ${managerAToken}`)
      ).status
    ).toBe(403);

    const listRes = await request(app)
      .get("/api/admin/inquiries")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items).toHaveLength(1);
    const inquiryId = listRes.body.data.items[0]._id;

    // Assign strictly to Manager A
    const patchRes = await request(app)
      .patch(`/api/admin/inquiries/${inquiryId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        assignedManagerId: managerAId.toString(),
        adminNote: "Please follow up with a custom quote.",
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.status).toBe("in_progress");
    expect(patchRes.body.data.assignedManagerName).toBe("Royal Kitchen BD");

    // Manager A sees it; Manager B does NOT
    const mgrARes = await request(app)
      .get("/api/inquiries/assigned")
      .set("Authorization", `Bearer ${managerAToken}`);
    expect(mgrARes.status).toBe(200);
    expect(mgrARes.body.data.items).toHaveLength(1);

    const mgrBRes = await request(app)
      .get("/api/inquiries/assigned")
      .set("Authorization", `Bearer ${managerBToken}`);
    expect(mgrBRes.status).toBe(200);
    expect(mgrBRes.body.data.items).toHaveLength(0);

    // Only Manager A received the forwarding notification
    const allNotifications = await mockDb.collection("notifications").find({}).toArray();
    const mgrNotifs = allNotifications.filter(
      (n) => n.type === "contact_inquiry_assigned"
    );
    expect(mgrNotifs).toHaveLength(1);
    expect(mgrNotifs[0].recipientId).toBe(managerAId.toString());

    // Admin can delete with audit log
    const delRes = await request(app)
      .delete(`/api/admin/inquiries/${inquiryId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deleted).toBe(true);
  });
});
