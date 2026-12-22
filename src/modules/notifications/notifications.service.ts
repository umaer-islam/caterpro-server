import { getCollections } from "../../config/db.js";
import type { NotificationType } from "../../types/models.js";
import { NotFoundError } from "../../utils/errors.js";
import { toObjectId } from "../../utils/ids.js";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination.js";

export interface CreateNotificationInput {
  recipientId: string;
  type: NotificationType;
  title: string;
  message: string;
  link?: string;
}

export async function createNotification(input: CreateNotificationInput): Promise<void> {
  const { notifications } = getCollections();
  await notifications.insertOne({
    recipientId: input.recipientId,
    type: input.type,
    title: input.title,
    message: input.message,
    link: input.link,
    isRead: false,
    createdAt: new Date(),
  });
}

export async function listUserNotifications(
  userId: string,
  query: { page?: unknown; limit?: unknown; unreadOnly?: boolean }
) {
  const { notifications } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 20, 50);

  const filter: Record<string, unknown> = { recipientId: userId };
  if (query.unreadOnly) {
    filter.isRead = false;
  }

  const [items, total, unreadCount] = await Promise.all([
    notifications.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    notifications.countDocuments(filter),
    notifications.countDocuments({ recipientId: userId, isRead: false }),
  ]);

  return {
    items,
    unreadCount,
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function markNotificationRead(userId: string, notificationId: string) {
  const { notifications } = getCollections();
  const _id = toObjectId(notificationId, "notification ID");

  const updated = await notifications.findOneAndUpdate(
    { _id, recipientId: userId },
    { $set: { isRead: true } },
    { returnDocument: "after" }
  );

  if (!updated) {
    throw new NotFoundError("Notification not found");
  }

  return updated;
}

export async function markAllNotificationsRead(userId: string) {
  const { notifications } = getCollections();
  const result = await notifications.updateMany(
    { recipientId: userId, isRead: false },
    { $set: { isRead: true } }
  );
  return { modifiedCount: result.modifiedCount };
}
