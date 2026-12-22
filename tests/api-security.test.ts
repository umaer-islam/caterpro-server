import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

describe("API health & security boundaries", () => {
  const app = createApp();

  it("returns ok from GET /api/health", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.status).toBe("ok");
  });

  it("rejects unauthenticated requests to protected routes", async () => {
    const [meRes, bookingsRes, adminRes, payRes] = await Promise.all([
      request(app).get("/api/users/me"),
      request(app).get("/api/bookings/my"),
      request(app).get("/api/admin/users"),
      request(app).post("/api/payments/init").send({ bookingId: "507f1f77bcf86cd799439011" }),
    ]);

    expect(meRes.status).toBe(401);
    expect(bookingsRes.status).toBe(401);
    expect(adminRes.status).toBe(401);
    expect(payRes.status).toBe(401);
  });

  it("returns structured 404 for unknown routes", async () => {
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("ROUTE_NOT_FOUND");
  });
});
