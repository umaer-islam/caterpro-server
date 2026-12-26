import { ObjectId } from "mongodb";
import { getCollections } from "../../config/db.js";
import type { UserDoc, UserRole, UserStatus } from "../../types/models.js";
import { BadRequestError, NotFoundError } from "../../utils/errors.js";
import { escapeRegex, isValidObjectId } from "../../utils/ids.js";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination.js";
import { recordAuditLog } from "../audit/audit.service.js";
import { createNotification } from "../notifications/notifications.service.js";

function sanitizeUser(user: UserDoc) {
  return {
    id: user.id ?? user._id.toString(),
    name: user.name,
    email: user.email,
    image: user.image ?? null,
    role: (user.role ?? "customer") as UserRole,
    status: (user.status ?? "active") as UserStatus,
    phone: user.phone ?? "",
    businessName: user.businessName ?? "",
    businessDescription: user.businessDescription ?? "",
    businessAddress: user.businessAddress ?? "",
    businessImage: user.businessImage ?? null,
    createdAt: user.createdAt ?? null,
    updatedAt: user.updatedAt ?? null,
  };
}

function userLookupFilter(userId: string) {
  const filters: Record<string, unknown>[] = [{ id: userId }];
  if (isValidObjectId(userId)) {
    filters.push({ _id: new ObjectId(userId) });
  }
  return { $or: filters };
}

export async function getUserProfile(userId: string) {
  const { users } = getCollections();
  const user = await users.findOne(userLookupFilter(userId));
  if (!user) {
    throw new NotFoundError("User not found");
  }
  return sanitizeUser(user);
}

export async function updateOwnProfile(
  userId: string,
  payload: {
    name?: string;
    phone?: string;
    businessName?: string;
    businessDescription?: string;
    businessAddress?: string;
    businessImage?: string | null;
    image?: string | null;
  },
  role: UserRole = "customer"
) {
  const { users } = getCollections();
  const updates: Record<string, unknown> = { updatedAt: new Date() };
  const canManageBusiness = role === "manager" || role === "admin";

  if (payload.name !== undefined) updates.name = payload.name;
  if (payload.phone !== undefined) updates.phone = payload.phone;
  if (canManageBusiness) {
    if (payload.businessName !== undefined) updates.businessName = payload.businessName;
    if (payload.businessDescription !== undefined) {
      updates.businessDescription = payload.businessDescription;
    }
    if (payload.businessAddress !== undefined) {
      updates.businessAddress = payload.businessAddress;
    }
    if (payload.businessImage !== undefined) {
      updates.businessImage = payload.businessImage;
    }
  }
  if (payload.image !== undefined) updates.image = payload.image;

  const updated = await users.findOneAndUpdate(
    userLookupFilter(userId),
    { $set: updates },
    { returnDocument: "after" }
  );

  if (!updated) {
    throw new NotFoundError("User not found");
  }
  return sanitizeUser(updated);
}

export async function listUsersForAdmin(query: {
  page?: unknown;
  limit?: unknown;
  role?: string;
  status?: string;
  search?: string;
}) {
  const { users } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 20, 100);

  const filter: Record<string, unknown> = {};
  if (query.role && ["customer", "manager", "admin"].includes(query.role)) {
    filter.role = query.role;
  }
  if (query.status && ["active", "suspended"].includes(query.status)) {
    filter.status = query.status;
  }
  if (query.search && query.search.trim()) {
    const regex = { $regex: escapeRegex(query.search.trim()), $options: "i" };
    filter.$or = [{ name: regex }, { email: regex }, { businessName: regex }];
  }

  const [docs, total] = await Promise.all([
    users.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    users.countDocuments(filter),
  ]);

  return {
    items: docs.map(sanitizeUser),
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function updateUserRoleByAdmin(
  actor: { id: string; role: UserRole },
  targetUserId: string,
  newRole: UserRole,
  ipAddress?: string
) {
  const { users } = getCollections();
  const existing = await users.findOne(userLookupFilter(targetUserId));
  if (!existing) {
    throw new NotFoundError("Target user not found");
  }

  const resolvedTargetId = existing.id ?? existing._id.toString();
  if (actor.id === resolvedTargetId && newRole !== "admin") {
    throw new BadRequestError("Admins cannot demote their own active admin account");
  }

  const previousRole = existing.role ?? "customer";
  const updated = await users.findOneAndUpdate(
    userLookupFilter(targetUserId),
    { $set: { role: newRole, updatedAt: new Date() } },
    { returnDocument: "after" }
  );

  if (!updated) {
    throw new NotFoundError("Target user not found");
  }

  const resolvedId = updated.id ?? updated._id.toString();

  await recordAuditLog({
    actorId: actor.id,
    actorRole: actor.role,
    action: "USER_ROLE_UPDATED",
    targetType: "user",
    targetId: resolvedId,
    details: { previousRole, newRole, email: updated.email },
    ipAddress,
  });

  await createNotification({
    recipientId: resolvedId,
    type: "role_updated",
    title: "Account Role Updated",
    message: `Your CaterPro account role has been updated from ${previousRole} to ${newRole}.`,
    link: `/dashboard/${newRole}`,
  });

  return sanitizeUser(updated);
}

export async function updateUserStatusByAdmin(
  actor: { id: string; role: UserRole },
  targetUserId: string,
  newStatus: UserStatus,
  ipAddress?: string
) {
  const { users } = getCollections();
  const existing = await users.findOne(userLookupFilter(targetUserId));
  if (!existing) {
    throw new NotFoundError("Target user not found");
  }

  const resolvedTargetId = existing.id ?? existing._id.toString();
  if (actor.id === resolvedTargetId && newStatus === "suspended") {
    throw new BadRequestError("Admins cannot suspend their own account");
  }

  const previousStatus = existing.status ?? "active";
  const updated = await users.findOneAndUpdate(
    userLookupFilter(targetUserId),
    { $set: { status: newStatus, updatedAt: new Date() } },
    { returnDocument: "after" }
  );

  if (!updated) {
    throw new NotFoundError("Target user not found");
  }

  const resolvedId = updated.id ?? updated._id.toString();

  await recordAuditLog({
    actorId: actor.id,
    actorRole: actor.role,
    action: "USER_STATUS_UPDATED",
    targetType: "user",
    targetId: resolvedId,
    details: { previousStatus, newStatus, email: updated.email },
    ipAddress,
  });

  return sanitizeUser(updated);
}
