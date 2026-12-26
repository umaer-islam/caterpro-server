import { getCollections } from "../../config/db.js";
import type { NewsletterSubscriberStatus, UserRole } from "../../types/models.js";
import { NotFoundError } from "../../utils/errors.js";
import { escapeRegex, toObjectId } from "../../utils/ids.js";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination.js";
import { recordAuditLog } from "../audit/audit.service.js";
import { createNotification } from "../notifications/notifications.service.js";

async function notifyAdminsOfSubscriber(email: string, reactivated: boolean) {
  const { users } = getCollections();
  const admins = await users
    .find({ role: "admin", status: { $ne: "suspended" } })
    .toArray();

  await Promise.allSettled(
    admins.map((admin) =>
      createNotification({
        recipientId: admin.id ?? admin._id.toString(),
        type: "newsletter_subscribed",
        title: reactivated
          ? "Newsletter Subscriber Returned"
          : "New Newsletter Subscriber",
        message: reactivated
          ? `${email} re-subscribed to CaterPro newsletter updates.`
          : `${email} subscribed to CaterPro newsletter updates.`,
        link: "/dashboard/admin/newsletter",
      })
    )
  );
}

export async function subscribeNewsletter(input: {
  email: string;
  source?: string;
}) {
  const { newsletterSubscribers } = getCollections();
  const email = input.email.trim().toLowerCase();
  const source = (input.source?.trim() || "footer").slice(0, 40);
  const now = new Date();

  const existing = await newsletterSubscribers.findOne({ email });
  if (existing) {
    if (existing.status === "active") {
      return {
        subscriber: existing,
        alreadySubscribed: true,
        reactivated: false,
      };
    }

    const reactivatedDoc = await newsletterSubscribers.findOneAndUpdate(
      { _id: existing._id },
      {
        $set: {
          status: "active" as NewsletterSubscriberStatus,
          source,
          subscribedAt: now,
          updatedAt: now,
        },
        $unset: { unsubscribedAt: "" as const },
      },
      { returnDocument: "after" }
    );

    await notifyAdminsOfSubscriber(email, true);

    return {
      subscriber: reactivatedDoc ?? { ...existing, status: "active", updatedAt: now },
      alreadySubscribed: false,
      reactivated: true,
    };
  }

  const doc = {
    email,
    status: "active" as NewsletterSubscriberStatus,
    source,
    subscribedAt: now,
    createdAt: now,
    updatedAt: now,
  };

  try {
    const result = await newsletterSubscribers.insertOne(doc);
    await notifyAdminsOfSubscriber(email, false);
    return {
      subscriber: { _id: result.insertedId, ...doc },
      alreadySubscribed: false,
      reactivated: false,
    };
  } catch (err: unknown) {
    if (
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      (err as { code?: number }).code === 11000
    ) {
      const winner = await newsletterSubscribers.findOne({ email });
      return {
        subscriber: winner ?? doc,
        alreadySubscribed: true,
        reactivated: false,
      };
    }
    throw err;
  }
}

export async function listNewsletterSubscribers(query: {
  page?: unknown;
  limit?: unknown;
  status?: string;
  search?: string;
}) {
  const { newsletterSubscribers } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 25, 100);

  const filter: Record<string, unknown> = {};
  if (query.status === "active" || query.status === "unsubscribed") {
    filter.status = query.status;
  }
  if (query.search?.trim()) {
    filter.email = { $regex: escapeRegex(query.search.trim()), $options: "i" };
  }

  const [items, total, totalAll, activeCount, unsubscribedCount] =
    await Promise.all([
      newsletterSubscribers
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      newsletterSubscribers.countDocuments(filter),
      newsletterSubscribers.countDocuments({}),
      newsletterSubscribers.countDocuments({ status: "active" }),
      newsletterSubscribers.countDocuments({ status: "unsubscribed" }),
    ]);

  return {
    items,
    counts: {
      total: totalAll,
      active: activeCount,
      unsubscribed: unsubscribedCount,
    },
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function updateNewsletterSubscriberStatus(
  subscriberId: string,
  status: NewsletterSubscriberStatus,
  adminUser: { id: string; role: UserRole },
  ipAddress?: string
) {
  const { newsletterSubscribers } = getCollections();
  const _id = toObjectId(subscriberId, "subscriber ID");
  const now = new Date();

  const update =
    status === "unsubscribed"
      ? { $set: { status, unsubscribedAt: now, updatedAt: now } }
      : {
          $set: { status, subscribedAt: now, updatedAt: now },
          $unset: { unsubscribedAt: "" as const },
        };

  const updated = await newsletterSubscribers.findOneAndUpdate(
    { _id },
    update,
    { returnDocument: "after" }
  );

  if (!updated) {
    throw new NotFoundError("Newsletter subscriber not found");
  }

  await recordAuditLog({
    actorId: adminUser.id,
    actorRole: adminUser.role,
    action: "newsletter.status_updated",
    targetType: "newsletter_subscriber",
    targetId: subscriberId,
    details: { email: updated.email, status },
    ipAddress,
  });

  return updated;
}

export async function deleteNewsletterSubscriber(
  subscriberId: string,
  adminUser: { id: string; role: UserRole },
  ipAddress?: string
) {
  const { newsletterSubscribers } = getCollections();
  const _id = toObjectId(subscriberId, "subscriber ID");

  const deleted = await newsletterSubscribers.findOneAndDelete({ _id });
  if (!deleted) {
    throw new NotFoundError("Newsletter subscriber not found");
  }

  await recordAuditLog({
    actorId: adminUser.id,
    actorRole: adminUser.role,
    action: "newsletter.deleted",
    targetType: "newsletter_subscriber",
    targetId: subscriberId,
    details: { email: deleted.email },
    ipAddress,
  });

  return { deleted: true, id: subscriberId };
}
