import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { listAuditLogs } from "./audit.service.js";

const auditRouter = Router();

auditRouter.get(
  "/",
  requireAuth,
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const result = await listAuditLogs({
      page: req.query.page,
      limit: req.query.limit,
      targetType: typeof req.query.targetType === "string" ? req.query.targetType : undefined,
      action: typeof req.query.action === "string" ? req.query.action : undefined,
    });
    res.json({ success: true, data: result });
  })
);

export { auditRouter };
