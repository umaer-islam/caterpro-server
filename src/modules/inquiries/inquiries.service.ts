import crypto from "node:crypto";
import { getCollections } from "../../config/db.js";
import type {
  ContactInquiryStatus,
  ContactInquiryTopic,
  UserRole,
} from "../../types/models.js";
import { BadRequestError, NotFoundError } from "../../utils/errors.js";
import { escapeRegex, toObjectId } from "../../utils/ids.js";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination.js";
import { recordAuditLog } from "../audit/audit.service.js";
import { createNotification } from "../notifications/notifications.service.js";

const ALLOWED_STATUSES = new Set<ContactInquiryStatus>([
  "new",
  "in_progress",
  "replied",
  "archived",
]);
const ALLOWED_TOPICS = new Set<ContactInquiryTopic>([
  "booking",
  "partnership",
  "billing",
  "feedback",
]);

function generateRefCode(): string {
  const digits = crypto.randomInt(100000, 999999);
  return `CPQ-${digits}`;
}

async function notifyAdminsOfInquiry(
  refCode: string,
  name: string,
  topic: ContactInquiryTopic
) {
  const { users } = getCollections();
  const admins = await users
    .find({ role: "admin", status: { $ne: "suspended" } })
    .toArray();

  await Promise.allSettled(
    admins.map((admin) =>
      createNotification({
        recipientId: admin.id ?? admin._id.toString(),
        type: "contact_inquiry",
        title: `New Contact Inquiry (${refCode})`,
        message: `${name} sent a ${topic} message from the Contact page.`,
        link: "/dashboard/admin/inquiries",
      })
    )
  );
}

export async function submitContactInquiry(input: {
  name: string;
  email: string;
  topic: ContactInquiryTopic;
  eventDate?: string;
  guests?: number;
  message: string;
}) {
  const { contactInquiries } = getCollections();
  const now = new Date();
  const refCode = generateRefCode();

  const doc = {
    refCode,
    name: input.name.trim(),
    email: input.email.trim().toLowerCase(),
    topic: input.topic,
    ...(input.topic === "booking" && input.eventDate
      ? { eventDate: input.eventDate.trim() }
      : {}),
    ...(input.topic === "booking" && typeof input.guests === "number"
      ? { guests: Math.floor(input.guests) }
      : {}),
    message: input.message.trim(),
    status: "new" as ContactInquiryStatus,
    createdAt: now,
    updatedAt: now,
  };

  await contactInquiries.insertOne(doc);
  await notifyAdminsOfInquiry(refCode, doc.name, doc.topic);

  return {
    submitted: true,
    refCode,
  };
}

export async function listAdminInquiries(query: {
  page?: unknown;
  limit?: unknown;
  status?: string;
  topic?: string;
  search?: string;
}) {
  const { contactInquiries } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 15, 100);

  const filter: Record<string, unknown> = {};
  if (query.status && ALLOWED_STATUSES.has(query.status as ContactInquiryStatus)) {
    filter.status = query.status;
  }
  if (query.topic && ALLOWED_TOPICS.has(query.topic as ContactInquiryTopic)) {
    filter.topic = query.topic;
  }
  if (query.search?.trim()) {
    const safe = escapeRegex(query.search.trim());
    filter.$or = [
      { refCode: { $regex: safe, $options: "i" } },
      { name: { $regex: safe, $options: "i" } },
      { email: { $regex: safe, $options: "i" } },
      { message: { $regex: safe, $options: "i" } },
    ];
  }

  const [items, total, totalAll, newCount, inProgressCount, repliedCount] =
    await Promise.all([
      contactInquiries
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      contactInquiries.countDocuments(filter),
      contactInquiries.countDocuments({}),
      contactInquiries.countDocuments({ status: "new" }),
      contactInquiries.countDocuments({ status: "in_progress" }),
      contactInquiries.countDocuments({ status: "replied" }),
    ]);

  return {
    items,
    counts: {
      total: totalAll,
      new: newCount,
      in_progress: inProgressCount,
      replied: repliedCount,
    },
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function listManagerAssignedInquiries(
  managerId: string,
  query: { page?: unknown; limit?: unknown; status?: string }
) {
  const { contactInquiries } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 15, 100);

  const filter: Record<string, unknown> = { assignedManagerId: managerId };
  if (query.status && ALLOWED_STATUSES.has(query.status as ContactInquiryStatus)) {
    filter.status = query.status;
  }

  const [items, total] = await Promise.all([
    contactInquiries
      .find(filter)
      .sort({ assignedAt: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    contactInquiries.countDocuments(filter),
  ]);

  return {
    items,
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function updateAdminInquiry(
  id: string,
  patch: {
    status?: ContactInquiryStatus;
    adminNote?: string;
    assignedManagerId?: string | null;
  },
  actor: { id: string; role: UserRole },
  ipAddress?: string
) {
  const { contactInquiries, users } = getCollections();
  const objectId = toObjectId(id, "inquiry ID");
  const existing = await contactInquiries.findOne({ _id: objectId });
  if (!existing) {
    throw new NotFoundError("Contact inquiry not found");
  }

  const setFields: Record<string, unknown> = { updatedAt: new Date() };
  const unsetFields: Record<string, "" | undefined> = {};

  if (patch.status) {
    setFields.status = patch.status;
  }
  if (typeof patch.adminNote === "string") {
    setFields.adminNote = patch.adminNote.trim().slice(0, 1000);
  }

  let notifiedManagerId: string | null = null;
  if (patch.assignedManagerId === null || patch.assignedManagerId === "") {
    unsetFields.assignedManagerId = "";
    unsetFields.assignedManagerName = "";
    unsetFields.assignedAt = "";
    unsetFields.assignedBy = "";
  } else if (typeof patch.assignedManagerId === "string") {
    const manager = await users.findOne({
      $or: [
        { id: patch.assignedManagerId },
        ...(patch.assignedManagerId.length === 24
          ? [{ _id: toObjectId(patch.assignedManagerId, "manager ID") }]
          : []),
      ],
      role: "manager",
      status: { $ne: "suspended" },
    });
    if (!manager) {
      throw new BadRequestError("Active catering manager not found");
    }
    const resolvedManagerId = manager.id ?? manager._id.toString();
    const resolvedManagerName = manager.businessName || manager.name;
    setFields.assignedManagerId = resolvedManagerId;
    setFields.assignedManagerName = resolvedManagerName;
    setFields.assignedAt = new Date();
    setFields.assignedBy = actor.id;
    if (!patch.status && existing.status === "new") {
      setFields.status = "in_progress";
    }
    if (existing.assignedManagerId !== resolvedManagerId) {
      notifiedManagerId = resolvedManagerId;
    }
  }

  const updateDoc: Record<string, unknown> = { $set: setFields };
  if (Object.keys(unsetFields).length > 0) {
    updateDoc.$unset = unsetFields;
  }

  const updated = await contactInquiries.findOneAndUpdate(
    { _id: objectId },
    updateDoc,
    { returnDocument: "after" }
  );

  if (notifiedManagerId) {
    await createNotification({
      recipientId: notifiedManagerId,
      type: "contact_inquiry_assigned",
      title: `Inquiry Forwarded (${existing.refCode})`,
      message: `Admin forwarded ${existing.name}'s ${existing.topic} inquiry to you.`,
      link: "/dashboard/manager/inquiries",
    }).catch(() => {});
  }

  await recordAuditLog({
    actorId: actor.id,
    actorRole: actor.role,
    action: "CONTACT_INQUIRY_UPDATED",
    targetType: "contact_inquiry",
    targetId: id,
    details: {
      refCode: existing.refCode,
      status: setFields.status ?? existing.status,
      assignedManagerId: setFields.assignedManagerId ?? null,
    },
    ipAddress,
  });

  return updated;
}

export async function deleteAdminInquiry(
  id: string,
  actor: { id: string; role: UserRole },
  ipAddress?: string
) {
  const { contactInquiries } = getCollections();
  const objectId = toObjectId(id, "inquiry ID");
  const deleted = await contactInquiries.findOneAndDelete({ _id: objectId });
  if (!deleted) {
    throw new NotFoundError("Contact inquiry not found");
  }

  await recordAuditLog({
    actorId: actor.id,
    actorRole: actor.role,
    action: "CONTACT_INQUIRY_DELETED",
    targetType: "contact_inquiry",
    targetId: id,
    details: { refCode: deleted.refCode, email: deleted.email },
    ipAddress,
  });

  return { deleted: true, id };
}
