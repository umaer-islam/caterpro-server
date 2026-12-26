import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import { managerApplicationLimiter } from "../../middlewares/rateLimit.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { validateBody } from "../../middlewares/validate.middleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { httpUrlSchema } from "../../utils/ids.js";
import {
  getMyManagerApplications,
  listManagerApplicationsForAdmin,
  reviewManagerApplication,
  submitManagerApplication,
} from "./managerApplications.service.js";

const submitSchema = z.object({
  businessName: z.string().trim().min(2).max(120),
  businessPhone: z.string().trim().min(6).max(30),
  businessAddress: z.string().trim().min(5).max(300),
  serviceAreas: z.string().trim().min(2).max(200),
  yearsExperience: z.coerce.number().int().min(0).max(60),
  maxGuestCapacity: z.coerce.number().int().min(10).max(50000),
  specialties: z.array(z.string().trim().min(1).max(40)).min(1).max(10),
  hygieneCertified: z.boolean(),
  whyJoin: z.string().trim().min(20).max(1000),
  sampleMenuHighlight: z.string().trim().min(10).max(600),
  portfolioUrl: httpUrlSchema.optional().or(z.literal("")),
});

const reviewSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  message: z.string().trim().max(600).optional(),
});

const managerApplicationsRouter = Router();

managerApplicationsRouter.post(
  "/",
  requireAuth,
  requireRole("customer"),
  managerApplicationLimiter,
  validateBody(submitSchema),
  asyncHandler(async (req, res) => {
    const data = await submitManagerApplication(req.authUser!, {
      ...req.body,
      portfolioUrl: req.body.portfolioUrl || undefined,
    });
    res.status(201).json({ success: true, data });
  })
);

managerApplicationsRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const data = await getMyManagerApplications(req.authUser!.id);
    res.json({ success: true, data });
  })
);

const adminManagerApplicationsRouter = Router();

adminManagerApplicationsRouter.use(requireAuth, requireRole("admin"));

adminManagerApplicationsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const data = await listManagerApplicationsForAdmin({
      page: req.query.page,
      limit: req.query.limit,
      status:
        typeof req.query.status === "string" ? req.query.status : undefined,
      search:
        typeof req.query.search === "string" ? req.query.search : undefined,
    });
    res.json({ success: true, data });
  })
);

adminManagerApplicationsRouter.patch(
  "/:id/review",
  validateBody(reviewSchema),
  asyncHandler(async (req, res) => {
    const data = await reviewManagerApplication(
      {
        id: req.authUser!.id,
        name: req.authUser!.name,
        role: req.authUser!.role,
      },
      String(req.params.id),
      req.body,
      req.ip
    );
    res.json({ success: true, data });
  })
);

export { managerApplicationsRouter, adminManagerApplicationsRouter };
