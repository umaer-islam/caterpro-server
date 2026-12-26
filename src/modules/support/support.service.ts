import { randomBytes } from "node:crypto";
import { ObjectId } from "mongodb";
import { getCollections } from "../../config/db.js";
import type {
  ManagerReplyTarget,
  SupportMessage,
  SupportMessageVisibility,
  SupportTicketCategory,
  SupportTicketDoc,
  SupportTicketPriority,
  SupportTicketStatus,
  UserRole,
} from "../../types/models.js";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from "../../utils/errors.js";
import { toObjectId } from "../../utils/ids.js";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination.js";
import { recordAuditLog } from "../audit/audit.service.js";
import { createNotification } from "../notifications/notifications.service.js";

function generateTicketCode(): string {
  const token = randomBytes(3).toString("hex").toUpperCase();
  return `TKT-${token}`;
}

const VALID_TICKET_STATUSES = new Set<string>([
  "open",
  "in_progress",
  "awaiting_manager",
  "resolved",
  "closed",
]);

const VALID_TICKET_CATEGORIES = new Set<string>([
  "booking",
  "payment",
  "package",
  "account",
  "complaint",
  "technical",
  "other",
]);

const VALID_REQUESTER_ROLES = new Set<string>(["customer", "manager"]);

function resolveUserId(user: { _id?: unknown; id?: string }): string {
  return user.id ?? String(user._id ?? "");
}

async function getAdminUserIds(): Promise<string[]> {
  const { users } = getCollections();
  const admins = await users
    .find(
      { role: "admin", status: { $ne: "suspended" } },
      { projection: { _id: 1, id: 1 } }
    )
    .toArray();
  return admins.map((a) => resolveUserId(a)).filter(Boolean);
}

async function notifyAdmins(params: {
  title: string;
  message: string;
  link: string;
  type:
    | "support_ticket_created"
    | "support_ticket_replied"
    | "support_ticket_updated";
}) {
  const adminIds = await getAdminUserIds();
  await Promise.allSettled(
    adminIds.map((recipientId) =>
      createNotification({
        recipientId,
        type: params.type,
        title: params.title,
        message: params.message,
        link: params.link,
      })
    )
  );
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function serializeTicketForActor(
  ticket: SupportTicketDoc,
  actor: { id: string; role: UserRole }
) {
  const isAdmin = actor.role === "admin";
  const isAssignedManager =
    actor.role === "manager" && ticket.assignedManagerId === actor.id;
  const isRequester = ticket.requesterId === actor.id;

  const canSeeInternal = isAdmin || isAssignedManager;

  const visibleMessages = (ticket.messages ?? []).filter((msg) => {
    if (canSeeInternal) return true;
    return msg.visibility === "public";
  });

  return {
    _id: ticket._id?.toString() ?? "",
    ticketCode: ticket.ticketCode,
    requesterId: ticket.requesterId,
    requesterName: ticket.requesterName,
    requesterEmail: isAdmin || isRequester ? ticket.requesterEmail : undefined,
    requesterRole: ticket.requesterRole,
    subject: ticket.subject,
    description: ticket.description,
    category: ticket.category,
    priority: ticket.priority,
    status: ticket.status,
    bookingId: ticket.bookingId?.toString(),
    bookingCode: ticket.bookingCode,
    assignedManagerId: ticket.assignedManagerId,
    assignedManagerName: ticket.assignedManagerName,
    assignedAt: ticket.assignedAt,
    managerReplyTarget:
      isAdmin || isAssignedManager ? ticket.managerReplyTarget : undefined,
    escalationNote:
      isAdmin || isAssignedManager ? ticket.escalationNote : undefined,
    messages: visibleMessages,
    messageCount: visibleMessages.length,
    lastMessageAt: ticket.lastMessageAt,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
    viewerRelation: isAdmin
      ? "admin"
      : isAssignedManager && !isRequester
        ? "assigned_manager"
        : "requester",
  };
}

export interface CreateSupportTicketInput {
  subject: string;
  description: string;
  category: SupportTicketCategory;
  priority?: SupportTicketPriority;
  bookingId?: string;
}

export async function createSupportTicket(
  actor: { id: string; name: string; email: string; role: UserRole },
  input: CreateSupportTicketInput
) {
  if (actor.role === "admin") {
    throw new ForbiddenError("Admins manage tickets rather than opening requester tickets");
  }

  const { supportTickets, bookings } = getCollections();

  let bookingObjectId: ObjectId | undefined;
  let bookingCode: string | undefined;

  if (input.bookingId && input.bookingId.trim()) {
    const _bookingId = toObjectId(input.bookingId.trim(), "booking ID");
    const booking = await bookings.findOne({ _id: _bookingId });
    if (!booking) {
      throw new NotFoundError("Referenced booking not found");
    }
    const ownsBooking =
      actor.role === "customer"
        ? booking.customerId === actor.id
        : booking.managerId === actor.id;
    if (!ownsBooking) {
      throw new ForbiddenError("You can only link your own bookings to a ticket");
    }
    bookingObjectId = booking._id;
    bookingCode = booking.bookingCode;
  }

  const now = new Date();
  const doc: Omit<SupportTicketDoc, "_id"> = {
    ticketCode: generateTicketCode(),
    requesterId: actor.id,
    requesterName: actor.name,
    requesterEmail: actor.email,
    requesterRole: actor.role,
    subject: input.subject.trim(),
    description: input.description.trim(),
    category: input.category,
    priority: input.priority ?? "normal",
    status: "open",
    bookingId: bookingObjectId,
    bookingCode,
    messages: [],
    lastMessageAt: now,
    createdAt: now,
    updatedAt: now,
  };

  const result = await supportTickets.insertOne(doc);
  const created: SupportTicketDoc = { _id: result.insertedId, ...doc };

  await notifyAdmins({
    type: "support_ticket_created",
    title: `New ${actor.role === "manager" ? "Manager" : "Customer"} Support Ticket`,
    message: `${created.ticketCode}: ${created.subject} (by ${actor.name})`,
    link: "/dashboard/admin/support",
  });

  return serializeTicketForActor(created, actor);
}

export async function listMySupportTickets(
  actor: { id: string; role: UserRole },
  query: { page?: unknown; limit?: unknown; status?: string }
) {
  const { supportTickets } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 20, 50);

  const filter: Record<string, unknown> = { requesterId: actor.id };
  if (query.status && VALID_TICKET_STATUSES.has(query.status)) {
    filter.status = query.status;
  }

  const [items, total] = await Promise.all([
    supportTickets
      .find(filter)
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    supportTickets.countDocuments(filter),
  ]);

  return {
    items: items.map((t) => serializeTicketForActor(t, actor)),
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function listAssignedSupportTickets(
  actor: { id: string; role: UserRole },
  query: { page?: unknown; limit?: unknown; status?: string }
) {
  const { supportTickets } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 20, 50);

  const filter: Record<string, unknown> = { assignedManagerId: actor.id };
  if (query.status && VALID_TICKET_STATUSES.has(query.status)) {
    filter.status = query.status;
  }

  const [items, total] = await Promise.all([
    supportTickets
      .find(filter)
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    supportTickets.countDocuments(filter),
  ]);

  return {
    items: items.map((t) => serializeTicketForActor(t, actor)),
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function listAdminSupportTickets(
  admin: { id: string; role: UserRole },
  query: {
    page?: unknown;
    limit?: unknown;
    status?: string;
    category?: string;
    requesterRole?: string;
    search?: string;
    escalated?: string;
  }
) {
  const { supportTickets } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 25, 100);

  const filter: Record<string, unknown> = {};
  if (query.status && VALID_TICKET_STATUSES.has(query.status)) {
    filter.status = query.status;
  }
  if (query.category && VALID_TICKET_CATEGORIES.has(query.category)) {
    filter.category = query.category;
  }
  if (query.requesterRole && VALID_REQUESTER_ROLES.has(query.requesterRole)) {
    filter.requesterRole = query.requesterRole;
  }
  if (query.escalated === "true") {
    filter.assignedManagerId = { $exists: true, $ne: "" };
  } else if (query.escalated === "false") {
    filter.assignedManagerId = { $exists: false };
  }
  if (query.search && query.search.trim()) {
    const rx = new RegExp(escapeRegex(query.search.trim()), "i");
    filter.$or = [
      { ticketCode: rx },
      { subject: rx },
      { requesterName: rx },
      { bookingCode: rx },
      { assignedManagerName: rx },
    ];
  }

  const [items, total, countsAgg] = await Promise.all([
    supportTickets
      .find(filter)
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    supportTickets.countDocuments(filter),
    supportTickets
      .aggregate<{ _id: SupportTicketStatus; count: number }>([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ])
      .toArray(),
  ]);

  const counts = {
    total: 0,
    open: 0,
    in_progress: 0,
    awaiting_manager: 0,
    resolved: 0,
    closed: 0,
  };
  for (const row of countsAgg) {
    if (row._id in counts) {
      counts[row._id] = row.count;
    }
    counts.total += row.count;
  }

  return {
    items: items.map((t) => serializeTicketForActor(t, admin)),
    counts,
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function getSupportTicketById(
  ticketId: string,
  actor: { id: string; role: UserRole }
) {
  const { supportTickets } = getCollections();
  const _id = toObjectId(ticketId, "ticket ID");

  const ticket = await supportTickets.findOne({ _id });
  if (!ticket) {
    throw new NotFoundError("Support ticket not found");
  }

  const isAllowed =
    actor.role === "admin" ||
    ticket.requesterId === actor.id ||
    (actor.role === "manager" && ticket.assignedManagerId === actor.id);

  if (!isAllowed) {
    throw new ForbiddenError("You do not have access to this support ticket");
  }

  return serializeTicketForActor(ticket, actor);
}

export async function replyToSupportTicket(
  ticketId: string,
  actor: { id: string; name: string; role: UserRole },
  input: {
    body: string;
    visibility?: SupportMessageVisibility;
  }
) {
  const { supportTickets } = getCollections();
  const _id = toObjectId(ticketId, "ticket ID");

  const ticket = await supportTickets.findOne({ _id });
  if (!ticket) {
    throw new NotFoundError("Support ticket not found");
  }

  const isAdmin = actor.role === "admin";
  const isRequester = ticket.requesterId === actor.id;
  const isAssignedManager =
    actor.role === "manager" && ticket.assignedManagerId === actor.id;

  if (!isAdmin && !isRequester && !isAssignedManager) {
    throw new ForbiddenError("You do not have permission to reply to this ticket");
  }

  if (ticket.status === "closed" && !isAdmin) {
    throw new BadRequestError("This support ticket is closed");
  }

  let visibility: SupportMessageVisibility = "public";
  let recipientTarget: SupportMessage["recipientTarget"] = "all";
  let nextStatus: SupportTicketStatus = ticket.status;

  if (isAdmin) {
    if (input.visibility === "admin_manager" && ticket.assignedManagerId) {
      visibility = "admin_manager";
      recipientTarget = "manager";
    } else {
      visibility = "public";
      recipientTarget = ticket.requesterRole === "manager" ? "manager" : "customer";
    }
    if (ticket.status === "open") {
      nextStatus = "in_progress";
    }
  } else if (isAssignedManager && !isRequester) {
    // Admin explicitly controls who the assigned Manager must reply to!
    const target: ManagerReplyTarget = ticket.managerReplyTarget ?? "admin";
    if (target === "admin") {
      visibility = "admin_manager";
      recipientTarget = "admin";
    } else {
      visibility = "public";
      recipientTarget = "customer";
    }
    if (ticket.status === "awaiting_manager" || ticket.status === "open") {
      nextStatus = "in_progress";
    }
  } else {
    // Requester (customer or manager on their own ticket)
    visibility = "public";
    recipientTarget = "admin";
  }

  const now = new Date();
  const newMessage: SupportMessage = {
    _id: new ObjectId().toString(),
    senderId: actor.id,
    senderName: actor.name,
    senderRole: actor.role,
    body: input.body.trim(),
    visibility,
    recipientTarget,
    createdAt: now,
  };

  const updated = await supportTickets.findOneAndUpdate(
    { _id },
    {
      $push: { messages: newMessage },
      $set: { status: nextStatus, lastMessageAt: now, updatedAt: now },
    },
    { returnDocument: "after" }
  );

  if (!updated) {
    throw new NotFoundError("Support ticket not found");
  }

  // Send targeted notifications respecting privacy strictly
  if (isAdmin) {
    if (visibility === "admin_manager" && updated.assignedManagerId) {
      await createNotification({
        recipientId: updated.assignedManagerId,
        type: "support_ticket_replied",
        title: "Admin Note on Assigned Complaint",
        message: `${updated.ticketCode}: ${updated.subject}`,
        link: "/dashboard/manager/support",
      });
    } else {
      const requesterLink =
        updated.requesterRole === "manager"
          ? "/dashboard/manager/support"
          : "/dashboard/customer/support";
      await createNotification({
        recipientId: updated.requesterId,
        type: "support_ticket_replied",
        title: "Support Reply from Admin",
        message: `${updated.ticketCode}: Admin replied to "${updated.subject}"`,
        link: requesterLink,
      });
    }
  } else if (isAssignedManager && !isRequester) {
    await notifyAdmins({
      type: "support_ticket_replied",
      title: `Manager Replied on ${updated.ticketCode}`,
      message: `${actor.name} replied (${visibility === "admin_manager" ? "Admin only" : "Visible to customer"})`,
      link: "/dashboard/admin/support",
    });

    if (visibility === "public") {
      await createNotification({
        recipientId: updated.requesterId,
        type: "support_ticket_replied",
        title: "Response from Catering Manager",
        message: `${updated.ticketCode}: ${actor.name} responded to "${updated.subject}"`,
        link: "/dashboard/customer/support",
      });
    }
  } else {
    await notifyAdmins({
      type: "support_ticket_replied",
      title: `New Reply on ${updated.ticketCode}`,
      message: `${actor.name} replied to "${updated.subject}"`,
      link: "/dashboard/admin/support",
    });

    if (
      updated.assignedManagerId &&
      updated.managerReplyTarget === "customer"
    ) {
      await createNotification({
        recipientId: updated.assignedManagerId,
        type: "support_ticket_replied",
        title: `Customer Replied on ${updated.ticketCode}`,
        message: `${actor.name} posted an update on "${updated.subject}"`,
        link: "/dashboard/manager/support",
      });
    }
  }

  return serializeTicketForActor(updated, actor);
}

export async function assignTicketToManager(
  ticketId: string,
  admin: { id: string; name: string; role: UserRole },
  input: {
    managerId: string;
    managerReplyTarget: ManagerReplyTarget;
    note?: string;
  },
  ipAddress?: string
) {
  const { supportTickets, users } = getCollections();
  const _id = toObjectId(ticketId, "ticket ID");

  const ticket = await supportTickets.findOne({ _id });
  if (!ticket) {
    throw new NotFoundError("Support ticket not found");
  }

  if (ticket.requesterRole !== "customer") {
    throw new BadRequestError(
      "Only customer tickets or complaints can be escalated to a catering manager"
    );
  }

  const managerLookup: Array<Record<string, unknown>> = [
    { id: input.managerId },
  ];
  if (ObjectId.isValid(input.managerId)) {
    managerLookup.push({ _id: new ObjectId(input.managerId) });
  }
  const manager = await users.findOne({
    $or: managerLookup,
    role: "manager",
    status: { $ne: "suspended" },
  });
  if (!manager) {
    throw new NotFoundError("Active Catering Manager not found");
  }

  const managerId = resolveUserId(manager) || input.managerId;
  const managerName =
    (manager as unknown as { businessName?: string }).businessName ||
    manager.name ||
    "Catering Manager";

  const now = new Date();
  const noteTrimmed = input.note?.trim();

  const pushOps: Record<string, unknown> = {};
  if (noteTrimmed) {
    pushOps.messages = {
      _id: new ObjectId().toString(),
      senderId: admin.id,
      senderName: admin.name,
      senderRole: "admin",
      body: noteTrimmed,
      visibility: "admin_manager" as SupportMessageVisibility,
      recipientTarget: "manager" as const,
      createdAt: now,
    };
  }

  const updateQuery: Record<string, unknown> = {
    $set: {
      assignedManagerId: managerId,
      assignedManagerName: managerName,
      assignedBy: admin.id,
      assignedAt: now,
      managerReplyTarget: input.managerReplyTarget,
      ...(noteTrimmed ? { escalationNote: noteTrimmed } : {}),
      status:
        ticket.status === "resolved" || ticket.status === "closed"
          ? ticket.status
          : "awaiting_manager",
      lastMessageAt: now,
      updatedAt: now,
    },
  };
  if (Object.keys(pushOps).length > 0) {
    updateQuery.$push = pushOps;
  }

  const updated = await supportTickets.findOneAndUpdate({ _id }, updateQuery, {
    returnDocument: "after",
  });
  if (!updated) {
    throw new NotFoundError("Support ticket not found");
  }

  await recordAuditLog({
    actorId: admin.id,
    actorRole: admin.role,
    action: "support_ticket_escalated",
    targetType: "support_ticket",
    targetId: ticketId,
    details: {
      ticketCode: updated.ticketCode,
      assignedManagerId: managerId,
      managerReplyTarget: input.managerReplyTarget,
    },
    ipAddress,
  });

  await createNotification({
    recipientId: managerId,
    type: "support_complaint_assigned",
    title: "Customer Complaint Assigned",
    message: `${updated.ticketCode}: "${updated.subject}" — please reply to ${
      input.managerReplyTarget === "admin" ? "Admin (private)" : "the Customer"
    }.`,
    link: "/dashboard/manager/support",
  });

  return serializeTicketForActor(updated, admin);
}

export async function updateSupportTicketByAdmin(
  ticketId: string,
  admin: { id: string; role: UserRole },
  input: {
    status?: SupportTicketStatus;
    priority?: SupportTicketPriority;
    managerReplyTarget?: ManagerReplyTarget;
  },
  ipAddress?: string
) {
  const { supportTickets } = getCollections();
  const _id = toObjectId(ticketId, "ticket ID");

  const ticket = await supportTickets.findOne({ _id });
  if (!ticket) {
    throw new NotFoundError("Support ticket not found");
  }

  const setFields: Record<string, unknown> = { updatedAt: new Date() };
  if (input.status) setFields.status = input.status;
  if (input.priority) setFields.priority = input.priority;
  if (input.managerReplyTarget) {
    if (!ticket.assignedManagerId) {
      throw new BadRequestError("Assign a manager before setting manager reply target");
    }
    setFields.managerReplyTarget = input.managerReplyTarget;
  }

  const updated = await supportTickets.findOneAndUpdate(
    { _id },
    { $set: setFields },
    { returnDocument: "after" }
  );
  if (!updated) {
    throw new NotFoundError("Support ticket not found");
  }

  await recordAuditLog({
    actorId: admin.id,
    actorRole: admin.role,
    action: "support_ticket_updated",
    targetType: "support_ticket",
    targetId: ticketId,
    details: {
      ticketCode: updated.ticketCode,
      ...input,
    },
    ipAddress,
  });

  if (
    input.status &&
    input.status !== ticket.status &&
    (input.status === "resolved" || input.status === "closed")
  ) {
    const link =
      updated.requesterRole === "manager"
        ? "/dashboard/manager/support"
        : "/dashboard/customer/support";
    await createNotification({
      recipientId: updated.requesterId,
      type: "support_ticket_updated",
      title: `Ticket ${input.status === "resolved" ? "Resolved" : "Closed"}`,
      message: `${updated.ticketCode}: "${updated.subject}" is now ${input.status}.`,
      link,
    });
  }

  if (
    input.managerReplyTarget &&
    input.managerReplyTarget !== ticket.managerReplyTarget &&
    updated.assignedManagerId
  ) {
    await createNotification({
      recipientId: updated.assignedManagerId,
      type: "support_ticket_updated",
      title: "Reply Recipient Updated",
      message: `${updated.ticketCode}: Please direct your reply to ${
        input.managerReplyTarget === "admin" ? "Admin (private)" : "the Customer"
      }.`,
      link: "/dashboard/manager/support",
    });
  }

  return serializeTicketForActor(updated, admin);
}
