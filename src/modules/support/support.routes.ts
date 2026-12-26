import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import { supportTicketLimiter } from "../../middlewares/rateLimit.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { validateBody } from "../../middlewares/validate.middleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { paramStr } from "../../utils/ids.js";
import {
  assignTicketToManager,
  createSupportTicket,
  getSupportTicketById,
  listAdminSupportTickets,
  listAssignedSupportTickets,
  listMySupportTickets,
  replyToSupportTicket,
  updateSupportTicketByAdmin,
} from "./support.service.js";

const createTicketSchema = z.object({
  subject: z.string().trim().min(4).max(160),
  description: z.string().trim().min(10).max(3000),
  category: z.enum([
    "booking",
    "payment",
    "package",
    "account",
    "complaint",
    "technical",
    "other",
  ]),
  priority: z.enum(["low", "normal", "high"]).optional(),
  bookingId: z.string().trim().optional(),
});

const replySchema = z.object({
  body: z.string().trim().min(1).max(3000),
  visibility: z.enum(["public", "admin_manager"]).optional(),
});

const assignSchema = z.object({
  managerId: z.string().trim().min(1),
  managerReplyTarget: z.enum(["admin", "customer"]),
  note: z.string().trim().max(1500).optional(),
});

const adminUpdateSchema = z
  .object({
    status: z
      .enum(["open", "in_progress", "awaiting_manager", "resolved", "closed"])
      .optional(),
    priority: z.enum(["low", "normal", "high"]).optional(),
    managerReplyTarget: z.enum(["admin", "customer"]).optional(),
  })
  .refine(
    (v) =>
      v.status !== undefined ||
      v.priority !== undefined ||
      v.managerReplyTarget !== undefined,
    { message: "Provide at least one field to update" }
  );

const supportRouter = Router();

supportRouter.post(
  "/tickets",
  requireAuth,
  requireRole("customer", "manager"),
  supportTicketLimiter,
  validateBody(createTicketSchema),
  asyncHandler(async (req, res) => {
    const ticket = await createSupportTicket(req.authUser!, req.body);
    res.status(201).json({ success: true, data: ticket });
  })
);

supportRouter.get(
  "/tickets/my",
  requireAuth,
  requireRole("customer", "manager", "admin"),
  asyncHandler(async (req, res) => {
    const result = await listMySupportTickets(req.authUser!, {
      page: req.query.page,
      limit: req.query.limit,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
    });
    res.json({ success: true, data: result });
  })
);

supportRouter.get(
  "/tickets/assigned",
  requireAuth,
  requireRole("manager", "admin"),
  asyncHandler(async (req, res) => {
    const result = await listAssignedSupportTickets(req.authUser!, {
      page: req.query.page,
      limit: req.query.limit,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
    });
    res.json({ success: true, data: result });
  })
);

supportRouter.get(
  "/admin/tickets",
  requireAuth,
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const result = await listAdminSupportTickets(req.authUser!, {
      page: req.query.page,
      limit: req.query.limit,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      category:
        typeof req.query.category === "string" ? req.query.category : undefined,
      requesterRole:
        typeof req.query.requesterRole === "string"
          ? req.query.requesterRole
          : undefined,
      search: typeof req.query.search === "string" ? req.query.search : undefined,
      escalated:
        typeof req.query.escalated === "string" ? req.query.escalated : undefined,
    });
    res.json({ success: true, data: result });
  })
);

supportRouter.get(
  "/tickets/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const ticketId = paramStr(req.params.id, "ticket ID");
    const ticket = await getSupportTicketById(ticketId, req.authUser!);
    res.json({ success: true, data: ticket });
  })
);

supportRouter.post(
  "/tickets/:id/reply",
  requireAuth,
  validateBody(replySchema),
  asyncHandler(async (req, res) => {
    const ticketId = paramStr(req.params.id, "ticket ID");
    const ticket = await replyToSupportTicket(ticketId, req.authUser!, req.body);
    res.json({ success: true, data: ticket });
  })
);

supportRouter.patch(
  "/admin/tickets/:id/assign",
  requireAuth,
  requireRole("admin"),
  validateBody(assignSchema),
  asyncHandler(async (req, res) => {
    const ticketId = paramStr(req.params.id, "ticket ID");
    const ticket = await assignTicketToManager(
      ticketId,
      req.authUser!,
      req.body,
      req.ip
    );
    res.json({ success: true, data: ticket });
  })
);

supportRouter.patch(
  "/admin/tickets/:id",
  requireAuth,
  requireRole("admin"),
  validateBody(adminUpdateSchema),
  asyncHandler(async (req, res) => {
    const ticketId = paramStr(req.params.id, "ticket ID");
    const ticket = await updateSupportTicketByAdmin(
      ticketId,
      req.authUser!,
      req.body,
      req.ip
    );
    res.json({ success: true, data: ticket });
  })
);

export { supportRouter };
