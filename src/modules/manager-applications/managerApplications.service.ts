import { ObjectId } from "mongodb";
import { getCollections } from "../../config/db.js";
import type { ManagerApplicationStatus, UserRole } from "../../types/models.js";
import {
  AppError,
  NotFoundError,
} from "../../utils/errors.js";
import { escapeRegex, isValidObjectId, toObjectId } from "../../utils/ids.js";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination.js";
import { recordAuditLog } from "../audit/audit.service.js";
import { createNotification } from "../notifications/notifications.service.js";

export interface SubmitManagerApplicationInput {
  businessName: string;
  businessPhone: string;
  businessAddress: string;
  serviceAreas: string;
  yearsExperience: number;
  maxGuestCapacity: number;
  specialties: string[];
  hygieneCertified: boolean;
  whyJoin: string;
  sampleMenuHighlight: string;
  portfolioUrl?: string;
}

export async function submitManagerApplication(
  user: { id: string; name: string; email: string; role: UserRole },
  input: SubmitManagerApplicationInput
) {
  if (user.role !== "customer") {
    throw new AppError(
      user.role === "manager"
        ? "Your account is already authorized as a Catering Manager."
        : "Administrator accounts cannot apply for a manager role.",
      400,
      "ALREADY_PRIVILEGED"
    );
  }

  const { managerApplications, users } = getCollections();

  const existingPending = await managerApplications.findOne({
    userId: user.id,
    status: "pending",
  });
  if (existingPending) {
    throw new AppError(
      "You already have a pending Catering Manager application under review.",
      409,
      "APPLICATION_PENDING"
    );
  }

  const now = new Date();
  const doc = {
    userId: user.id,
    userName: user.name,
    userEmail: user.email,
    businessName: input.businessName.trim(),
    businessPhone: input.businessPhone.trim(),
    businessAddress: input.businessAddress.trim(),
    serviceAreas: input.serviceAreas.trim(),
    yearsExperience: input.yearsExperience,
    maxGuestCapacity: input.maxGuestCapacity,
    specialties: input.specialties
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10),
    hygieneCertified: input.hygieneCertified,
    whyJoin: input.whyJoin.trim(),
    sampleMenuHighlight: input.sampleMenuHighlight.trim(),
    ...(input.portfolioUrl?.trim() ? { portfolioUrl: input.portfolioUrl.trim() } : {}),
    status: "pending" as const,
    createdAt: now,
    updatedAt: now,
  };

  let insertedId: ObjectId;
  try {
    const result = await managerApplications.insertOne(doc);
    insertedId = result.insertedId;
  } catch (err: unknown) {
    if (
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      (err as { code?: number }).code === 11000
    ) {
      throw new AppError(
        "You already have a pending Catering Manager application under review.",
        409,
        "APPLICATION_PENDING"
      );
    }
    throw err;
  }

  // Notify every active platform administrator
  const admins = await users
    .find({ role: "admin", status: { $ne: "suspended" } })
    .toArray();

  await Promise.allSettled(
    admins.map((admin) =>
      createNotification({
        recipientId: admin.id ?? admin._id.toString(),
        type: "manager_application_submitted",
        title: "New Manager Application",
        message: `${user.name} applied to become a Catering Manager for "${doc.businessName}".`,
        link: "/dashboard/admin/managers?tab=applications",
      })
    )
  );

  return { _id: insertedId, ...doc };
}

export async function getMyManagerApplications(userId: string) {
  const { managerApplications } = getCollections();
  const items = await managerApplications
    .find({ userId })
    .sort({ createdAt: -1 })
    .limit(10)
    .toArray();

  return {
    latest: items[0] ?? null,
    history: items,
  };
}

export async function listManagerApplicationsForAdmin(query: {
  page?: unknown;
  limit?: unknown;
  status?: string;
  search?: string;
}) {
  const { managerApplications } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 20, 100);

  const filter: Record<string, unknown> = {};
  if (
    query.status &&
    ["pending", "approved", "rejected"].includes(query.status)
  ) {
    filter.status = query.status as ManagerApplicationStatus;
  }

  if (query.search && query.search.trim()) {
    const regex = { $regex: escapeRegex(query.search.trim()), $options: "i" };
    filter.$or = [
      { userName: regex },
      { userEmail: regex },
      { businessName: regex },
      { serviceAreas: regex },
    ];
  }

  const [items, total, pendingCount] = await Promise.all([
    managerApplications
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    managerApplications.countDocuments(filter),
    managerApplications.countDocuments({ status: "pending" }),
  ]);

  return {
    items,
    pendingCount,
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function reviewManagerApplication(
  actor: { id: string; name: string; role: UserRole },
  applicationId: string,
  payload: {
    decision: "approved" | "rejected";
    message?: string;
  },
  ipAddress?: string
) {
  const trimmedMessage = (payload.message ?? "").trim();
  if (payload.decision === "rejected" && trimmedMessage.length < 5) {
    throw new AppError(
      "Please provide a clear reason (at least 5 characters) when rejecting an application.",
      400,
      "REJECTION_REASON_REQUIRED"
    );
  }

  const { managerApplications, users } = getCollections();
  const _id = toObjectId(applicationId, "application ID");

  const existing = await managerApplications.findOne({ _id });
  if (!existing) {
    throw new NotFoundError("Manager application not found");
  }
  if (existing.status !== "pending") {
    throw new AppError(
      `This application has already been ${existing.status}.`,
      409,
      "APPLICATION_ALREADY_REVIEWED"
    );
  }

  const now = new Date();
  const updated = await managerApplications.findOneAndUpdate(
    { _id, status: "pending" },
    {
      $set: {
        status: payload.decision,
        reviewedBy: actor.id,
        reviewedByName: actor.name,
        reviewedAt: now,
        adminMessage:
          trimmedMessage ||
          (payload.decision === "approved"
            ? "Welcome to CaterPro! Your Catering Manager account is now active."
            : ""),
        updatedAt: now,
      },
    },
    { returnDocument: "after" }
  );

  if (!updated) {
    throw new AppError(
      "This application has already been reviewed.",
      409,
      "APPLICATION_ALREADY_REVIEWED"
    );
  }

  const resolvedUserFilter = isValidObjectId(updated.userId)
    ? { $or: [{ id: updated.userId }, { _id: new ObjectId(updated.userId) }] }
    : { id: updated.userId };

  if (payload.decision === "approved") {
    await users.findOneAndUpdate(resolvedUserFilter, {
      $set: {
        role: "manager",
        businessName: updated.businessName,
        businessAddress: updated.businessAddress,
        businessDescription: updated.whyJoin.slice(0, 600),
        phone: updated.businessPhone,
        updatedAt: now,
      },
    });
  }

  await recordAuditLog({
    actorId: actor.id,
    actorRole: actor.role,
    action:
      payload.decision === "approved"
        ? "MANAGER_APPLICATION_APPROVED"
        : "MANAGER_APPLICATION_REJECTED",
    targetType: "manager_application",
    targetId: updated._id!.toString(),
    details: {
      applicantId: updated.userId,
      applicantEmail: updated.userEmail,
      businessName: updated.businessName,
      decision: payload.decision,
      adminMessage: updated.adminMessage,
    },
    ipAddress,
  });

  if (payload.decision === "approved") {
    await createNotification({
      recipientId: updated.userId,
      type: "manager_application_reviewed",
      title: "Manager Application Approved!",
      message: `Congratulations! Your application for "${updated.businessName}" was approved. Note from Admin: ${updated.adminMessage}`,
      link: "/dashboard/manager",
    });
  } else {
    await createNotification({
      recipientId: updated.userId,
      type: "manager_application_reviewed",
      title: "Manager Application Update",
      message: `Your application for "${updated.businessName}" was not approved. Reason: ${updated.adminMessage}`,
      link: "/dashboard/customer/become-manager",
    });
  }

  return updated;
}
