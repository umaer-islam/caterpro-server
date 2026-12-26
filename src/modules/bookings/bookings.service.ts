import { ObjectId } from "mongodb";
import { getCollections } from "../../config/db.js";
import type {
  BookingDoc,
  BookingStatus,
  UserRole,
} from "../../types/models.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../utils/errors.js";
import {
  escapeRegex,
  generateBookingCode,
  isValidObjectId,
  toObjectId,
} from "../../utils/ids.js";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination.js";
import { recordAuditLog } from "../audit/audit.service.js";
import { createNotification } from "../notifications/notifications.service.js";

export const ALLOWED_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  Pending: ["Confirmed", "Rejected", "Cancelled"],
  Confirmed: ["Preparation"],
  Preparation: ["In Progress"],
  "In Progress": ["Completed"],
  Completed: [],
  Rejected: [],
  Cancelled: [],
};

const VALID_BOOKING_STATUSES = new Set<string>([
  "Pending",
  "Confirmed",
  "Preparation",
  "In Progress",
  "Completed",
  "Rejected",
  "Cancelled",
]);

const VALID_PAYMENT_STATUSES = new Set<string>([
  "unpaid",
  "pending",
  "paid",
  "failed",
  "cancelled",
]);

export function calculateBookingTotal(pricePerPerson: number, guestCount: number): number {
  if (!Number.isFinite(pricePerPerson) || pricePerPerson <= 0) {
    throw new BadRequestError("Package price per person must be positive");
  }
  if (!Number.isInteger(guestCount) || guestCount <= 0) {
    throw new BadRequestError("Guest count must be a positive integer");
  }
  return Math.round(pricePerPerson * guestCount * 100) / 100;
}

export function assertValidBookingTransition(
  currentStatus: BookingStatus,
  nextStatus: BookingStatus,
  actorRole: UserRole
): void {
  const allowedNext = ALLOWED_TRANSITIONS[currentStatus] ?? [];
  if (!allowedNext.includes(nextStatus)) {
    throw new ConflictError(
      `Invalid booking transition from "${currentStatus}" to "${nextStatus}"`
    );
  }

  if (nextStatus === "Cancelled") {
    if (actorRole !== "customer" && actorRole !== "admin") {
      throw new ForbiddenError("Only the customer or an admin can cancel a pending booking");
    }
    return;
  }

  if (actorRole !== "manager" && actorRole !== "admin") {
    throw new ForbiddenError(
      `Only the catering manager or an admin can transition a booking to "${nextStatus}"`
    );
  }
}

export interface CreateBookingInput {
  packageId: string;
  eventDate: string;
  eventTime: string;
  eventType: string;
  venueAddress: string;
  guestCount: number;
  specialNotes?: string;
}

export async function createBooking(
  customer: { id: string; name: string; email: string },
  input: CreateBookingInput
) {
  const { packages, categories, users, bookings } = getCollections();
  const packageObjId = toObjectId(input.packageId, "package ID");

  const pkg = await packages.findOne({ _id: packageObjId });
  if (!pkg || pkg.status !== "published") {
    throw new NotFoundError("Published catering package not found");
  }

  if (pkg.managerId === customer.id) {
    throw new BadRequestError("Managers cannot book their own catering package");
  }

  if (input.guestCount < pkg.minGuests || input.guestCount > pkg.maxGuests) {
    throw new BadRequestError(
      `Guest count must be between ${pkg.minGuests} and ${pkg.maxGuests} for this package`
    );
  }

  const parsedDate = new Date(`${input.eventDate}T00:00:00.000Z`);
  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== input.eventDate
  ) {
    throw new BadRequestError("Invalid event date");
  }
  const todayUtc = new Date();
  todayUtc.setUTCHours(0, 0, 0, 0);
  if (parsedDate < todayUtc) {
    throw new BadRequestError("Event date cannot be in the past");
  }

  const [category, manager] = await Promise.all([
    categories.findOne({ _id: pkg.categoryId }),
    users.findOne({
      $or: [
        { id: pkg.managerId },
        ...(isValidObjectId(pkg.managerId) ? [{ _id: new ObjectId(pkg.managerId) }] : []),
      ],
    }),
  ]);

  const totalAmount = calculateBookingTotal(pkg.pricePerPerson, input.guestCount);
  const now = new Date();
  const bookingCode = generateBookingCode();

  const doc: Omit<BookingDoc, "_id"> = {
    bookingCode,
    customerId: customer.id,
    customerName: customer.name,
    customerEmail: customer.email,
    managerId: pkg.managerId,
    packageId: pkg._id!,
    packageSnapshot: {
      packageId: pkg._id!.toString(),
      title: pkg.title,
      coverImage: pkg.coverImage,
      pricePerPerson: pkg.pricePerPerson,
      categoryId: pkg.categoryId.toString(),
      categoryName: category?.name ?? "Catering",
      managerId: pkg.managerId,
      managerName: manager?.businessName || manager?.name || "CaterPro Partner",
      menuItems: pkg.menuItems,
    },
    eventDate: input.eventDate,
    eventTime: input.eventTime.trim(),
    eventType: input.eventType.trim().toLowerCase(),
    venueAddress: input.venueAddress.trim(),
    guestCount: input.guestCount,
    pricePerPerson: pkg.pricePerPerson,
    totalAmount,
    specialNotes: input.specialNotes?.trim(),
    status: "Pending",
    paymentStatus: "unpaid",
    statusHistory: [
      {
        status: "Pending",
        changedBy: customer.id,
        changedByRole: "customer",
        note: "Booking request submitted",
        changedAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  const result = await bookings.insertOne(doc);
  const created = { ...doc, _id: result.insertedId };

  await createNotification({
    recipientId: pkg.managerId,
    type: "booking_created",
    title: "New Booking Request",
    message: `${customer.name} requested "${pkg.title}" for ${input.guestCount} guests on ${input.eventDate}.`,
    link: "/dashboard/manager/bookings",
  });

  return created;
}

export async function listCustomerBookings(
  customerId: string,
  query: { page?: unknown; limit?: unknown; status?: string }
) {
  const { bookings } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 15, 50);

  const filter: Record<string, unknown> = { customerId };
  if (query.status && VALID_BOOKING_STATUSES.has(query.status)) {
    filter.status = query.status;
  }

  const [items, total] = await Promise.all([
    bookings.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    bookings.countDocuments(filter),
  ]);

  return {
    items,
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function listManagerBookings(
  managerId: string,
  query: { page?: unknown; limit?: unknown; status?: string; view?: string }
) {
  const { bookings } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 20, 50);

  const filter: Record<string, unknown> = { managerId };
  if (query.view === "events") {
    filter.status = {
      $in: ["Confirmed", "Preparation", "In Progress", "Completed"],
    };
  }
  if (query.status && VALID_BOOKING_STATUSES.has(query.status)) {
    filter.status = query.status;
  }

  const sortOrder: Record<string, 1 | -1> =
    query.view === "events" ? { eventDate: 1, createdAt: -1 } : { createdAt: -1 };

  const [items, total] = await Promise.all([
    bookings.find(filter).sort(sortOrder).skip(skip).limit(limit).toArray(),
    bookings.countDocuments(filter),
  ]);

  return {
    items,
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function listAdminBookings(query: {
  page?: unknown;
  limit?: unknown;
  status?: string;
  paymentStatus?: string;
  managerId?: string;
  eventDate?: string;
  search?: string;
}) {
  const { bookings } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 20, 100);

  const filter: Record<string, unknown> = {};
  if (query.status && VALID_BOOKING_STATUSES.has(query.status)) {
    filter.status = query.status;
  }
  if (query.paymentStatus && VALID_PAYMENT_STATUSES.has(query.paymentStatus)) {
    filter.paymentStatus = query.paymentStatus;
  }
  if (query.managerId && query.managerId.trim()) filter.managerId = query.managerId.trim();
  if (query.eventDate && /^\d{4}-\d{2}-\d{2}$/.test(query.eventDate)) {
    filter.eventDate = query.eventDate;
  }
  if (query.search && query.search.trim()) {
    const regex = { $regex: escapeRegex(query.search.trim()), $options: "i" };
    filter.$or = [
      { bookingCode: regex },
      { customerName: regex },
      { customerEmail: regex },
      { "packageSnapshot.title": regex },
    ];
  }

  const [items, total] = await Promise.all([
    bookings.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    bookings.countDocuments(filter),
  ]);

  return {
    items,
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function getBookingById(
  bookingId: string,
  actor: { id: string; role: UserRole }
) {
  const { bookings } = getCollections();
  const _id = toObjectId(bookingId, "booking ID");

  const booking = await bookings.findOne({ _id });
  if (!booking) {
    throw new NotFoundError("Booking not found");
  }

  const isOwner = booking.customerId === actor.id || booking.managerId === actor.id;
  if (actor.role !== "admin" && !isOwner) {
    throw new ForbiddenError("You do not have permission to view this booking");
  }

  return booking;
}

export async function updateBookingStatus(
  actor: { id: string; role: UserRole },
  bookingId: string,
  nextStatus: BookingStatus,
  note?: string,
  ipAddress?: string
) {
  const { bookings } = getCollections();
  const _id = toObjectId(bookingId, "booking ID");

  const booking = await bookings.findOne({ _id });
  if (!booking) {
    throw new NotFoundError("Booking not found");
  }

  // Ownership check before transition check
  if (actor.role === "customer" && booking.customerId !== actor.id) {
    throw new ForbiddenError("You can only cancel your own bookings");
  }
  if (actor.role === "manager" && booking.managerId !== actor.id) {
    throw new ForbiddenError("You can only manage bookings for your own packages");
  }

  assertValidBookingTransition(booking.status, nextStatus, actor.role);

  const now = new Date();
  const updateSet: Record<string, unknown> = {
    status: nextStatus,
    updatedAt: now,
  };

  if (nextStatus === "Rejected" && note) {
    updateSet.rejectionReason = note.trim();
  }
  if (nextStatus === "Cancelled" && note) {
    updateSet.cancellationReason = note.trim();
  }

  const updated = await bookings.findOneAndUpdate(
    { _id, status: booking.status },
    {
      $set: updateSet,
      $push: {
        statusHistory: {
          status: nextStatus,
          changedBy: actor.id,
          changedByRole: actor.role,
          note: note?.trim(),
          changedAt: now,
        },
      },
    },
    { returnDocument: "after" }
  );

  if (!updated) {
    throw new ConflictError("Booking status changed concurrently. Please refresh and retry.");
  }

  if (actor.role === "admin") {
    await recordAuditLog({
      actorId: actor.id,
      actorRole: actor.role,
      action: "BOOKING_STATUS_OVERRIDDEN",
      targetType: "booking",
      targetId: bookingId,
      details: {
        bookingCode: booking.bookingCode,
        from: booking.status,
        to: nextStatus,
        note,
      },
      ipAddress,
    });
  }

  if (nextStatus === "Cancelled") {
    await createNotification({
      recipientId: booking.managerId,
      type: "booking_status_updated",
      title: "Booking Cancelled",
      message: `Booking ${booking.bookingCode} (${booking.packageSnapshot.title}) was cancelled by the customer.`,
      link: "/dashboard/manager/bookings",
    });
  } else {
    const paymentCue =
      nextStatus === "Completed"
        ? " You can now proceed to full payment and leave a review."
        : "";
    await createNotification({
      recipientId: booking.customerId,
      type: "booking_status_updated",
      title: `Booking ${nextStatus}`,
      message: `Your booking ${booking.bookingCode} for "${booking.packageSnapshot.title}" is now ${nextStatus}.${paymentCue}`,
      link: "/dashboard/customer/bookings",
    });
  }

  return updated;
}
