import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import {
  paymentCallbackLimiter,
  paymentInitLimiter,
} from "../../middlewares/rateLimit.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { validateBody } from "../../middlewares/validate.middleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import {
  initiatePayment,
  listAdminPayments,
  listCustomerPayments,
  listManagerPayments,
  markPaymentOutcome,
  verifyAndFinalizeSuccess,
} from "./payments.service.js";

const initPaymentSchema = z.object({
  bookingId: z.string().trim().min(1),
});

function readField(
  source: Record<string, unknown>,
  key: string
): string {
  const value = source[key];
  return typeof value === "string" ? value.trim() : "";
}

function redirectToClient(res: import("express").Response, pathWithQuery: string) {
  const base = /^https?:\/\//i.test(env.CLIENT_BASE_URL)
    ? env.CLIENT_BASE_URL
    : `https://${env.CLIENT_BASE_URL.replace(/^\/+/, "")}`;
  res.redirect(303, `${base}${pathWithQuery}`);
}

const paymentsRouter = Router();

paymentsRouter.post(
  "/init",
  requireAuth,
  requireRole("customer", "admin"),
  paymentInitLimiter,
  validateBody(initPaymentSchema),
  asyncHandler(async (req, res) => {
    const result = await initiatePayment(
      {
        id: req.authUser!.id,
        name: req.authUser!.name,
        email: req.authUser!.email,
        phone: req.authUser!.phone,
      },
      req.body.bookingId
    );
    res.status(201).json({ success: true, data: result });
  })
);

paymentsRouter.post(
  "/success",
  paymentCallbackLimiter,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const query = req.query as Record<string, unknown>;
    const tranId = readField(body, "tran_id") || readField(query, "tran_id");
    const valId = readField(body, "val_id") || readField(query, "val_id");

    if (!tranId || !valId) {
      redirectToClient(res, "/dashboard/customer/payments?status=error&reason=missing_params");
      return;
    }

    try {
      await verifyAndFinalizeSuccess(tranId, valId);
      redirectToClient(
        res,
        `/dashboard/customer/payments?status=success&tranId=${encodeURIComponent(tranId)}`
      );
    } catch {
      redirectToClient(
        res,
        `/dashboard/customer/payments?status=failed&tranId=${encodeURIComponent(tranId)}`
      );
    }
  })
);

paymentsRouter.post(
  "/fail",
  paymentCallbackLimiter,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const tranId = readField(body, "tran_id");
    if (tranId) {
      await markPaymentOutcome(tranId, "failed", body);
    }
    redirectToClient(
      res,
      `/dashboard/customer/payments?status=failed&tranId=${encodeURIComponent(tranId)}`
    );
  })
);

paymentsRouter.post(
  "/cancel",
  paymentCallbackLimiter,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const tranId = readField(body, "tran_id");
    if (tranId) {
      await markPaymentOutcome(tranId, "cancelled", body);
    }
    redirectToClient(
      res,
      `/dashboard/customer/payments?status=cancelled&tranId=${encodeURIComponent(tranId)}`
    );
  })
);

paymentsRouter.post(
  "/ipn",
  paymentCallbackLimiter,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const status = readField(body, "status").toUpperCase();
    const tranId = readField(body, "tran_id");
    const valId = readField(body, "val_id");
    const storeId = readField(body, "store_id");

    if (!tranId) {
      res.status(400).json({ success: false, message: "Missing tran_id" });
      return;
    }

    if (env.SSLCOMMERZ_STORE_ID && storeId && storeId !== env.SSLCOMMERZ_STORE_ID) {
      res.status(400).json({ success: false, message: "Invalid store_id" });
      return;
    }

    if ((status === "VALID" || status === "VALIDATED") && valId) {
      try {
        const payment = await verifyAndFinalizeSuccess(tranId, valId);
        res.json({ success: true, data: { status: payment.status, tranId } });
      } catch (err) {
        if (env.NODE_ENV !== "test") {
          console.error("[SSLCommerz IPN Validation Failed]", {
            tranId,
            error: err instanceof Error ? err.message : "unknown",
          });
        }
        res.status(400).json({ success: false, message: "IPN validation failed" });
      }
      return;
    }

    if (status === "FAILED") {
      await markPaymentOutcome(tranId, "failed", body);
    } else if (status === "CANCELLED") {
      await markPaymentOutcome(tranId, "cancelled", body);
    }

    res.json({ success: true, received: true });
  })
);

paymentsRouter.get(
  "/my",
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await listCustomerPayments(req.authUser!.id, {
      page: req.query.page,
      limit: req.query.limit,
    });
    res.json({ success: true, data: result });
  })
);

paymentsRouter.get(
  "/manager",
  requireAuth,
  requireRole("manager", "admin"),
  asyncHandler(async (req, res) => {
    const result = await listManagerPayments(req.authUser!.id, {
      page: req.query.page,
      limit: req.query.limit,
    });
    res.json({ success: true, data: result });
  })
);

paymentsRouter.get(
  "/admin",
  requireAuth,
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const result = await listAdminPayments({
      page: req.query.page,
      limit: req.query.limit,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
    });
    res.json({ success: true, data: result });
  })
);

export { paymentsRouter };
