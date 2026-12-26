import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { validateBody } from "../../middlewares/validate.middleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { httpUrlSchema, paramStr } from "../../utils/ids.js";
import {
  getUserProfile,
  listUsersForAdmin,
  updateOwnProfile,
  updateUserRoleByAdmin,
  updateUserStatusByAdmin,
} from "./users.service.js";

const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().max(30).optional(),
  businessName: z.string().trim().max(120).optional(),
  businessDescription: z.string().trim().max(600).optional(),
  businessAddress: z.string().trim().max(300).optional(),
  businessImage: httpUrlSchema.nullable().optional(),
  image: httpUrlSchema.nullable().optional(),
});

const updateRoleSchema = z.object({
  role: z.enum(["customer", "manager", "admin"]),
});

const updateStatusSchema = z.object({
  status: z.enum(["active", "suspended"]),
});

const usersRouter = Router();

usersRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const profile = await getUserProfile(req.authUser!.id);
    res.json({ success: true, data: profile });
  })
);

usersRouter.patch(
  "/me",
  requireAuth,
  validateBody(updateProfileSchema),
  asyncHandler(async (req, res) => {
    const updated = await updateOwnProfile(
      req.authUser!.id,
      req.body,
      req.authUser!.role
    );
    res.json({ success: true, data: updated });
  })
);

const adminUsersRouter = Router();

adminUsersRouter.get(
  "/",
  requireAuth,
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const result = await listUsersForAdmin({
      page: req.query.page,
      limit: req.query.limit,
      role: typeof req.query.role === "string" ? req.query.role : undefined,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      search: typeof req.query.search === "string" ? req.query.search : undefined,
    });
    res.json({ success: true, data: result });
  })
);

adminUsersRouter.patch(
  "/:id/role",
  requireAuth,
  requireRole("admin"),
  validateBody(updateRoleSchema),
  asyncHandler(async (req, res) => {
    const targetId = paramStr(req.params.id, "user ID");
    const updated = await updateUserRoleByAdmin(
      { id: req.authUser!.id, role: req.authUser!.role },
      targetId,
      req.body.role,
      req.ip
    );
    res.json({ success: true, data: updated });
  })
);

adminUsersRouter.patch(
  "/:id/status",
  requireAuth,
  requireRole("admin"),
  validateBody(updateStatusSchema),
  asyncHandler(async (req, res) => {
    const targetId = paramStr(req.params.id, "user ID");
    const updated = await updateUserStatusByAdmin(
      { id: req.authUser!.id, role: req.authUser!.role },
      targetId,
      req.body.status,
      req.ip
    );
    res.json({ success: true, data: updated });
  })
);

export { usersRouter, adminUsersRouter };
