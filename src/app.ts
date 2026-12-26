import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { corsOptions } from "./config/cors.js";
import { getDb, isDbInitialized } from "./config/db.js";
import { env } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middlewares/error.middleware.js";
import { apiLimiter } from "./middlewares/rateLimit.middleware.js";
import { aiRouter } from "./modules/ai/ai.routes.js";
import { analyticsRouter } from "./modules/analytics/analytics.routes.js";
import { auditRouter } from "./modules/audit/audit.routes.js";
import { adminUsersRouter, usersRouter } from "./modules/auth-users/users.routes.js";
import { bookingsRouter } from "./modules/bookings/bookings.routes.js";
import { categoriesRouter } from "./modules/categories/categories.routes.js";
import {
  adminInquiriesRouter,
  inquiriesRouter,
} from "./modules/inquiries/inquiries.routes.js";
import {
  adminManagerApplicationsRouter,
  managerApplicationsRouter,
} from "./modules/manager-applications/managerApplications.routes.js";
import {
  adminNewsletterRouter,
  newsletterRouter,
} from "./modules/newsletter/newsletter.routes.js";
import { notificationsRouter } from "./modules/notifications/notifications.routes.js";
import { packagesRouter } from "./modules/packages/packages.routes.js";
import { paymentsRouter } from "./modules/payments/payments.routes.js";
import { reviewsRouter } from "./modules/reviews/reviews.routes.js";
import { supportRouter } from "./modules/support/support.routes.js";
import { uploadsRouter } from "./modules/uploads/uploads.routes.js";

export function createApp() {
  const app = express();

  app.set("trust proxy", 1);
  const paymentCallbackPaths = new Set([
    "/api/payments/success",
    "/api/payments/fail",
    "/api/payments/cancel",
    "/api/payments/ipn",
  ]);
  const apiHelmet = helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: "cross-origin" },
  });
  const callbackHelmet = helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
  });
  const corsMiddleware = cors(corsOptions);
  app.use((req, res, next) => {
    const isPaymentCallback =
      req.method === "POST" && paymentCallbackPaths.has(req.path);
    const applyHelmet = isPaymentCallback ? callbackHelmet : apiHelmet;
    applyHelmet(req, res, (err?: unknown) => {
      if (err) {
        next(err);
        return;
      }
      // Browser-submitted POST callbacks from SSLCommerz carry Origin: https://sandbox.sslcommerz.com
      // (or live bank/gateway domains); they are verified server-side and redirect via 303,
      // so skip credentialed JSON-API CORS on these exact callback routes only.
      if (isPaymentCallback) {
        next();
        return;
      }
      corsMiddleware(req, res, next);
    });
  });

  if (env.NODE_ENV !== "test") {
    app.use(morgan("dev"));
  }

  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: false, limit: "1mb" }));
  app.use("/api", apiLimiter);

  app.get("/", (_req, res) => {
    res.json({
      success: true,
      name: "CaterPro – Catering Service Management Platform API",
      status: "running",
      health: "/api/health",
    });
  });

  app.get("/api/health", async (_req, res) => {
    let dbStatus: "connected" | "not_initialized" | "error" = "not_initialized";
    if (isDbInitialized()) {
      try {
        const db = getDb();
        if (typeof db.command === "function") {
          await db.command({ ping: 1 });
        }
        dbStatus = "connected";
      } catch {
        dbStatus = "error";
      }
    }

    const healthy = dbStatus !== "error";
    res.status(healthy ? 200 : 503).json({
      success: healthy,
      service: "caterpro-server",
      status: healthy ? "ok" : "degraded",
      db: dbStatus,
      timestamp: new Date().toISOString(),
    });
  });

  app.use("/api/users", usersRouter);
  app.use("/api/admin/users", adminUsersRouter);
  app.use("/api/admin/audit-logs", auditRouter);
  app.use("/api/manager-applications", managerApplicationsRouter);
  app.use("/api/admin/manager-applications", adminManagerApplicationsRouter);
  app.use("/api/categories", categoriesRouter);
  app.use("/api/packages", packagesRouter);
  app.use("/api/bookings", bookingsRouter);
  app.use("/api/payments", paymentsRouter);
  app.use("/api/reviews", reviewsRouter);
  app.use("/api/support", supportRouter);
  app.use("/api/notifications", notificationsRouter);
  app.use("/api/newsletter", newsletterRouter);
  app.use("/api/admin/newsletter", adminNewsletterRouter);
  app.use("/api/inquiries", inquiriesRouter);
  app.use("/api/admin/inquiries", adminInquiriesRouter);
  app.use("/api/analytics", analyticsRouter);
  app.use("/api/ai", aiRouter);
  app.use("/api/uploads", uploadsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
