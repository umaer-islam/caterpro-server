import http from "node:http";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { ObjectId } from "mongodb";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { setDbForTesting } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { InMemoryDb } from "./helpers/mock-mongo.js";

describe("Support Tickets & Complaint Escalation Workflow", () => {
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
      .setProtectedHeader({ alg: "EdDSA", kid: "support-test-key" })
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
      kid: "support-test-key",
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
    setDbForTesting(mockDb.asMongoDb());

    await mockDb.collection("user").insertMany([
      {
        _id: customerId,
        id: customerId.toString(),
        name: "Rafi Customer",
        email: "rafi@caterpro.test",
        role: "customer",
        status: "active",
      },
      {
        _id: managerAId,
        id: managerAId.toString(),
        name: "Saffron Kitchen",
        businessName: "Saffron Royal Kitchen",
        email: "saffron@caterpro.test",
        role: "manager",
        status: "active",
      },
      {
        _id: managerBId,
        id: managerBId.toString(),
        name: "Other Kitchen",
        email: "other@caterpro.test",
        role: "manager",
        status: "active",
      },
      {
        _id: adminId,
        id: adminId.toString(),
        name: "Platform Admin",
        email: "admin@caterpro.test",
        role: "admin",
        status: "active",
      },
    ]);
  });

  it("enforces managerReplyTarget routing between private admin replies and customer replies", async () => {
    const custToken = await signToken(customerId.toString());
    const mgrAToken = await signToken(managerAId.toString());
    const mgrBToken = await signToken(managerBId.toString());
    const adminToken = await signToken(adminId.toString());

    // 1. Customer creates complaint ticket
    const created = await request(app)
      .post("/api/support/tickets")
      .set("Authorization", `Bearer ${custToken}`)
      .send({
        subject: "Late beverage setup during reception",
        description: "The welcome drink counter opened 40 minutes after event start time.",
        category: "complaint",
        priority: "high",
      });
    expect(created.status).toBe(201);
    const ticketId = created.body.data._id;

    // 2. Admin escalates complaint to Manager A with managerReplyTarget = "admin"
    const assigned = await request(app)
      .patch(`/api/support/admin/tickets/${ticketId}/assign`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        managerId: managerAId.toString(),
        managerReplyTarget: "admin",
        note: "Please explain the delay privately before we respond to the host.",
      });
    expect(assigned.status).toBe(200);
    expect(assigned.body.data.status).toBe("awaiting_manager");
    expect(assigned.body.data.managerReplyTarget).toBe("admin");

    // 3. Unrelated Manager B cannot view or reply
    const forbiddenView = await request(app)
      .get(`/api/support/tickets/${ticketId}`)
      .set("Authorization", `Bearer ${mgrBToken}`);
    expect(forbiddenView.status).toBe(403);

    // 4. Manager A replies — forced PRIVATE (admin_manager) because target is "admin"
    const mgrPrivateReply = await request(app)
      .post(`/api/support/tickets/${ticketId}/reply`)
      .set("Authorization", `Bearer ${mgrAToken}`)
      .send({
        body: "INTERNAL: Traffic delayed our second van; driver arrived 35 mins late.",
        visibility: "public", // Attempted override must be ignored!
      });
    expect(mgrPrivateReply.status).toBe(200);
    const lastPrivate = mgrPrivateReply.body.data.messages.at(-1);
    expect(lastPrivate.visibility).toBe("admin_manager");

    // 5. Customer MUST NOT see admin escalation note or Manager A's private reply
    const custView1 = await request(app)
      .get(`/api/support/tickets/${ticketId}`)
      .set("Authorization", `Bearer ${custToken}`);
    expect(custView1.status).toBe(200);
    expect(custView1.body.data.messages).toHaveLength(0);
    expect(custView1.body.data.escalationNote).toBeUndefined();
    expect(custView1.body.data.managerReplyTarget).toBeUndefined();

    // 6. Admin sees BOTH internal messages
    const adminView = await request(app)
      .get(`/api/support/tickets/${ticketId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(adminView.status).toBe(200);
    expect(adminView.body.data.messages).toHaveLength(2);

    // 7. Admin switches reply target -> "customer"
    const switchTarget = await request(app)
      .patch(`/api/support/admin/tickets/${ticketId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ managerReplyTarget: "customer" });
    expect(switchTarget.status).toBe(200);
    expect(switchTarget.body.data.managerReplyTarget).toBe("customer");

    // 8. Manager A replies again -> now PUBLIC and visible to Customer!
    const mgrPublicReply = await request(app)
      .post(`/api/support/tickets/${ticketId}/reply`)
      .set("Authorization", `Bearer ${mgrAToken}`)
      .send({
        body: "We sincerely apologize for the delay and are offering a complimentary dessert upgrade next event.",
      });
    expect(mgrPublicReply.status).toBe(200);

    const custView2 = await request(app)
      .get(`/api/support/tickets/${ticketId}`)
      .set("Authorization", `Bearer ${custToken}`);
    expect(custView2.status).toBe(200);
    expect(custView2.body.data.messages).toHaveLength(1);
    expect(custView2.body.data.messages[0].body).toContain("sincerely apologize");
  });

  it("allows managers to create their own support tickets and receive admin answers", async () => {
    const mgrAToken = await signToken(managerAId.toString());
    const adminToken = await signToken(adminId.toString());

    const created = await request(app)
      .post("/api/support/tickets")
      .set("Authorization", `Bearer ${mgrAToken}`)
      .send({
        subject: "Settlement payout delay",
        description: "Need confirmation on when verified SSLCommerz payout settles.",
        category: "payment",
      });
    expect(created.status).toBe(201);
    const ticketId = created.body.data._id;

    const adminReply = await request(app)
      .post(`/api/support/tickets/${ticketId}/reply`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ body: "Payout batch clears every Tuesday. Your transaction is queued." });
    expect(adminReply.status).toBe(200);

    const resolved = await request(app)
      .patch(`/api/support/admin/tickets/${ticketId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "resolved" });
    expect(resolved.status).toBe(200);
    expect(resolved.body.data.status).toBe("resolved");
  });
});
