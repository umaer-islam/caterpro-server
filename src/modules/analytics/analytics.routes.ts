import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import {
  getAdminAnalytics,
  getCustomerAnalytics,
  getManagerAnalytics,
} from "./analytics.service.js";

const analyticsRouter = Router();

analyticsRouter.get(
  "/customer",
  requireAuth,
  asyncHandler(async (req, res) => {
    const data = await getCustomerAnalytics(req.authUser!.id);
    res.json({ success: true, data });
  })
);

analyticsRouter.get(
  "/manager",
  requireAuth,
  requireRole("manager", "admin"),
  asyncHandler(async (req, res) => {
    const data = await getManagerAnalytics(req.authUser!.id);
    res.json({ success: true, data });
  })
);

analyticsRouter.get(
  "/admin",
  requireAuth,
  requireRole("admin"),
  asyncHandler(async (_req, res) => {
    const data = await getAdminAnalytics();
    res.json({ success: true, data });
  })
);

export { analyticsRouter };
