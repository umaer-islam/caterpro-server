import http from "node:http";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { ObjectId } from "mongodb";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { setDbForTesting } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { InMemoryDb } from "./helpers/mock-mongo.js";

describe("Customer -> Manager Application & Admin Approval Workflow", () => {
  const app = createApp();
  let mockDb: InMemoryDb;
  let jwksServer: http.Server;
  let privateKey: CryptoKey;
  let publicJwk: Record<string, unknown>;

  const customerId = new ObjectId();
  const managerId = new ObjectId();
  const adminId = new ObjectId();

  const validPayload = {
    businessName: "Golden Plate Catering",
    businessPhone: "+8801712345678",
    businessAddress: "House 14, Road 7, Dhanmondi, Dhaka",
    serviceAreas: "Dhaka, Gazipur",
    yearsExperience: 5,
    maxGuestCapacity: 600,
    specialties: ["Wedding Catering", "Corporate Events"],
    hygieneCertified: true,
    whyJoin:
      "We run a licensed commercial kitchen serving corporate and wedding events across Dhaka for 5 years.",
    sampleMenuHighlight: "Signature Mutton Kacchi, Beef Rezala, and Shahi Borhani.",
    portfolioUrl: "https://example.com/golden-plate",
  };

  async function signToken(sub: string) {
    return new SignJWT({ sub })
      .setProtectedHeader({ alg: "EdDSA", kid: "mgr-app-test-key" })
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
      kid: "mgr-app-test-key",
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
        name: "Amina Applicant",
        email: "amina@caterpro.test",
        role: "customer",
        status: "active",
      },
      {
        _id: managerId,
        id: managerId.toString(),
        name: "Existing Manager",
        email: "mgr@caterpro.test",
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

  it("allows customer to submit application, notifies active admin, and blocks duplicate pending", async () => {
    const custToken = await signToken(customerId.toString());

    const submitRes = await request(app)
      .post("/api/manager-applications")
      .set("Authorization", `Bearer ${custToken}`)
      .send(validPayload);

    expect(submitRes.status).toBe(201);
    expect(submitRes.body.data.status).toBe("pending");
    expect(submitRes.body.data.businessName).toBe("Golden Plate Catering");

    // Admin received notification
    const adminNotifs = await mockDb
      .collection("notifications")
      .find({ recipientId: adminId.toString() })
      .toArray();
    expect(adminNotifs.length).toBe(1);
    expect(adminNotifs[0]!.type).toBe("manager_application_submitted");
    expect(adminNotifs[0]!.link).toContain("/dashboard/admin/managers");

    // Duplicate pending submission blocked
    const dupRes = await request(app)
      .post("/api/manager-applications")
      .set("Authorization", `Bearer ${custToken}`)
      .send(validPayload);
    expect(dupRes.status).toBe(409);
  });

  it("blocks non-customers from applying and blocks non-admins from admin review endpoints", async () => {
    const custToken = await signToken(customerId.toString());
    const mgrToken = await signToken(managerId.toString());

    const mgrApply = await request(app)
      .post("/api/manager-applications")
      .set("Authorization", `Bearer ${mgrToken}`)
      .send(validPayload);
    expect(mgrApply.status).toBe(403);

    const custListAdmin = await request(app)
      .get("/api/admin/manager-applications")
      .set("Authorization", `Bearer ${custToken}`);
    expect(custListAdmin.status).toBe(403);
  });

  it("requires rejection reason, keeps role as customer on reject, notifies applicant, and allows re-apply", async () => {
    const custToken = await signToken(customerId.toString());
    const adminToken = await signToken(adminId.toString());

    const created = await request(app)
      .post("/api/manager-applications")
      .set("Authorization", `Bearer ${custToken}`)
      .send(validPayload);
    const appId = created.body.data._id;

    // Reject without reason fails
    const badReject = await request(app)
      .patch(`/api/admin/manager-applications/${appId}/review`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ decision: "rejected", message: "" });
    expect(badReject.status).toBe(400);

    // Reject with reason succeeds
    const reason = "Please provide a valid commercial kitchen address and phone.";
    const rejectRes = await request(app)
      .patch(`/api/admin/manager-applications/${appId}/review`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ decision: "rejected", message: reason });

    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.status).toBe("rejected");
    expect(rejectRes.body.data.adminMessage).toBe(reason);

    // Customer role unchanged
    const userDoc = await mockDb
      .collection("user")
      .findOne({ _id: customerId });
    expect(userDoc!.role).toBe("customer");

    // Customer notified with exact rejection reasoning
    const custNotifs = await mockDb
      .collection("notifications")
      .find({ recipientId: customerId.toString() })
      .toArray();
    expect(custNotifs.length).toBe(1);
    expect(custNotifs[0]!.message).toContain(reason);

    // Double review blocked
    const secondReview = await request(app)
      .patch(`/api/admin/manager-applications/${appId}/review`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ decision: "approved" });
    expect(secondReview.status).toBe(409);

    // Re-applying after rejection works
    const reapplyRes = await request(app)
      .post("/api/manager-applications")
      .set("Authorization", `Bearer ${custToken}`)
      .send({
        ...validPayload,
        businessAddress: "Plot 22, Gulshan-1 Commercial Area, Dhaka",
      });
    expect(reapplyRes.status).toBe(201);
  });

  it("approves application, upgrades user role to manager, copies business profile, notifies & audit-logs", async () => {
    const custToken = await signToken(customerId.toString());
    const adminToken = await signToken(adminId.toString());

    const created = await request(app)
      .post("/api/manager-applications")
      .set("Authorization", `Bearer ${custToken}`)
      .send(validPayload);
    const appId = created.body.data._id;

    const welcomeMsg = "Great kitchen credentials — welcome to CaterPro!";
    const approveRes = await request(app)
      .patch(`/api/admin/manager-applications/${appId}/review`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ decision: "approved", message: welcomeMsg });

    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.status).toBe("approved");

    // Role upgraded & business profile populated
    const userDoc = await mockDb
      .collection("user")
      .findOne({ _id: customerId });
    expect(userDoc!.role).toBe("manager");
    expect(userDoc!.businessName).toBe("Golden Plate Catering");
    expect(userDoc!.phone).toBe("+8801712345678");

    // Audit log written
    const logs = await mockDb
      .collection("audit_logs")
      .find({ targetType: "manager_application" })
      .toArray();
    expect(logs.length).toBe(1);
    expect(logs[0]!.action).toBe("MANAGER_APPLICATION_APPROVED");

    // Customer notified
    const custNotifs = await mockDb
      .collection("notifications")
      .find({ recipientId: customerId.toString() })
      .toArray();
    expect(custNotifs.length).toBe(1);
    expect(custNotifs[0]!.title).toContain("Approved");
    expect(custNotifs[0]!.message).toContain(welcomeMsg);
  });
});
