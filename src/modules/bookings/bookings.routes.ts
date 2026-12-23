import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { validateBody } from "../../middlewares/validate.middleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { paramStr } from "../../utils/ids.js";
import {
  createBooking,
  getBookingById,
  listAdminBookings,
  listCustomerBookings,
  listManagerBookings,
  updateBookingStatus,
} from "./bookings.service.js";

const createBookingSchema = z.object({
  packageId: z.string().trim().min(1),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  eventTime: z.string().trim().min(2).max(40),
  eventType: z.string().trim().min(2).max(60),
  venueAddress: z.string().trim().min(5).max(300),
  guestCount: z.number().int().min(1).max(100000),
  specialNotes: z.string().trim().max(1000).optional(),
});

const updateStatusSchema = z.object({
  status: z.enum([
    "Confirmed",
    "Preparation",
    "In Progress",
    "Completed",
    "Rejected",
    "Cancelled",
  ]),
  note: z.string().trim().max(500).optional(),
});

const bookingsRouter = Router();

bookingsRouter.post(
  "/",
  requireAuth,
  requireRole("customer", "admin"),
  validateBody(createBookingSchema),
  asyncHandler(async (req, res) => {
    const created = await createBooking(
      {
        id: req.authUser!.id,
        name: req.authUser!.name,
        email: req.authUser!.email,
      },
      req.body
    );
    res.status(201).json({ success: true, data: created });
  })
);

bookingsRouter.get(
  "/my",
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await listCustomerBookings(req.authUser!.id, {
      page: req.query.page,
      limit: req.query.limit,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
    });
    res.json({ success: true, data: result });
  })
);

bookingsRouter.get(
  "/manager",
  requireAuth,
  requireRole("manager", "admin"),
  asyncHandler(async (req, res) => {
    const result = await listManagerBookings(req.authUser!.id, {
      page: req.query.page,
      limit: req.query.limit,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      view: typeof req.query.view === "string" ? req.query.view : undefined,
    });
    res.json({ success: true, data: result });
  })
);

bookingsRouter.get(
  "/admin",
  requireAuth,
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const result = await listAdminBookings({
      page: req.query.page,
      limit: req.query.limit,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      paymentStatus:
        typeof req.query.paymentStatus === "string" ? req.query.paymentStatus : undefined,
      managerId:
        typeof req.query.managerId === "string" ? req.query.managerId : undefined,
      eventDate:
        typeof req.query.eventDate === "string" ? req.query.eventDate : undefined,
      search: typeof req.query.search === "string" ? req.query.search : undefined,
    });
    res.json({ success: true, data: result });
  })
);

bookingsRouter.get(
  "/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = paramStr(req.params.id, "booking ID");
    const booking = await getBookingById(id, {
      id: req.authUser!.id,
      role: req.authUser!.role,
    });
    res.json({ success: true, data: booking });
  })
);

bookingsRouter.patch(
  "/:id/status",
  requireAuth,
  validateBody(updateStatusSchema),
  asyncHandler(async (req, res) => {
    const id = paramStr(req.params.id, "booking ID");
    const updated = await updateBookingStatus(
      { id: req.authUser!.id, role: req.authUser!.role },
      id,
      req.body.status,
      req.body.note,
      req.ip
    );
    res.json({ success: true, data: updated });
  })
);

export { bookingsRouter };
