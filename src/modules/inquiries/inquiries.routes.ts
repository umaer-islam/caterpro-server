import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import { contactInquiryLimiter } from "../../middlewares/rateLimit.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { validateBody } from "../../middlewares/validate.middleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { paramStr } from "../../utils/ids.js";
import {
  deleteAdminInquiry,
  listAdminInquiries,
  listManagerAssignedInquiries,
  submitContactInquiry,
  updateAdminInquiry,
} from "./inquiries.service.js";

const submitInquirySchema = z.object({
  name: z.string().trim().min(2, "Please enter your full name").max(120),
  email: z.string().trim().email("Please enter a valid email address").max(180),
  topic: z.enum(["booking", "partnership", "billing", "feedback"]),
  eventDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format")
    .optional(),
  guests: z.coerce.number().int().min(10).max(5000).optional(),
  message: z
    .string()
    .trim()
    .min(10, "Please write at least 10 characters")
    .max(1000, "Message must be 1000 characters or fewer"),
});

const updateInquirySchema = z.object({
  status: z.enum(["new", "in_progress", "replied", "archived"]).optional(),
  adminNote: z.string().trim().max(1000).optional(),
  assignedManagerId: z.string().trim().max(80).nullable().optional(),
});

const inquiriesRouter = Router();

inquiriesRouter.post(
  "/",
  contactInquiryLimiter,
  validateBody(submitInquirySchema),
  asyncHandler(async (req, res) => {
    const result = await submitContactInquiry(req.body);
    res.status(201).json({
      success: true,
      data: result,
    });
  })
);

inquiriesRouter.get(
  "/assigned",
  requireAuth,
  requireRole("manager"),
  asyncHandler(async (req, res) => {
    const result = await listManagerAssignedInquiries(req.authUser!.id, {
      page: req.query.page,
      limit: req.query.limit,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
    });
    res.json({ success: true, data: result });
  })
);

const adminInquiriesRouter = Router();

adminInquiriesRouter.use(requireAuth, requireRole("admin"));

adminInquiriesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const result = await listAdminInquiries({
      page: req.query.page,
      limit: req.query.limit,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      topic: typeof req.query.topic === "string" ? req.query.topic : undefined,
      search: typeof req.query.search === "string" ? req.query.search : undefined,
    });
    res.json({ success: true, data: result });
  })
);

adminInquiriesRouter.patch(
  "/:id",
  validateBody(updateInquirySchema),
  asyncHandler(async (req, res) => {
    const id = paramStr(req.params.id, "inquiry ID");
    const updated = await updateAdminInquiry(id, req.body, req.authUser!, req.ip);
    res.json({ success: true, data: updated });
  })
);

adminInquiriesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = paramStr(req.params.id, "inquiry ID");
    const result = await deleteAdminInquiry(id, req.authUser!, req.ip);
    res.json({ success: true, data: result });
  })
);

export { inquiriesRouter, adminInquiriesRouter };
