import { MongoServerError } from "mongodb";
import { getCollections } from "../../config/db.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../utils/errors.js";
import { toObjectId } from "../../utils/ids.js";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination.js";
import { createNotification } from "../notifications/notifications.service.js";

export async function createReview(
  customer: { id: string; name: string },
  input: { bookingId: string; rating: number; comment: string }
) {
  const { bookings, reviews, packages } = getCollections();
  const _bookingId = toObjectId(input.bookingId, "booking ID");

  const booking = await bookings.findOne({ _id: _bookingId });
  if (!booking) {
    throw new NotFoundError("Booking not found");
  }

  if (booking.customerId !== customer.id) {
    throw new ForbiddenError("You can only review your own bookings");
  }

  if (booking.status !== "Completed") {
    throw new BadRequestError("Reviews can only be submitted after service completion");
  }

  const now = new Date();
  const reviewDoc = {
    bookingId: booking._id!,
    packageId: booking.packageId,
    customerId: customer.id,
    customerName: customer.name,
    managerId: booking.managerId,
    rating: input.rating,
    comment: input.comment.trim(),
    createdAt: now,
    updatedAt: now,
  };

  try {
    const result = await reviews.insertOne(reviewDoc);

    const stats = await reviews
      .aggregate<{ avg: number; count: number }>([
        { $match: { packageId: booking.packageId } },
        {
          $group: {
            _id: "$packageId",
            avg: { $avg: "$rating" },
            count: { $sum: 1 },
          },
        },
      ])
      .toArray();

    const avg = stats[0] ? Math.round(stats[0].avg * 10) / 10 : input.rating;
    const count = stats[0]?.count ?? 1;

    await packages.updateOne(
      { _id: booking.packageId },
      { $set: { ratingAverage: avg, ratingCount: count, updatedAt: now } }
    );

    await createNotification({
      recipientId: booking.managerId,
      type: "review_received",
      title: "New Customer Review",
      message: `${customer.name} rated "${booking.packageSnapshot.title}" ${input.rating}/5 stars.`,
      link: `/packages/${booking.packageId.toString()}`,
    });

    return { ...reviewDoc, _id: result.insertedId };
  } catch (err) {
    if (err instanceof MongoServerError && err.code === 11000) {
      throw new ConflictError("You have already reviewed this booking");
    }
    throw err;
  }
}

export async function listPackageReviews(
  packageId: string,
  query: { page?: unknown; limit?: unknown }
) {
  const { reviews } = getCollections();
  const _packageId = toObjectId(packageId, "package ID");
  const { page, limit, skip } = parsePagination(query.page, query.limit, 10, 50);

  const filter = { packageId: _packageId };
  const [items, total] = await Promise.all([
    reviews.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    reviews.countDocuments(filter),
  ]);

  return {
    items,
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function listRecentReviews(limitRaw = 6) {
  const { reviews } = getCollections();
  const limit = Math.max(1, Math.min(12, Number(limitRaw) || 6));

  return reviews
    .aggregate([
      { $sort: { rating: -1, createdAt: -1 } },
      { $limit: limit },
      {
        $lookup: {
          from: "packages",
          localField: "packageId",
          foreignField: "_id",
          as: "packageDoc",
        },
      },
      {
        $project: {
          _id: 1,
          packageId: 1,
          customerName: 1,
          rating: 1,
          comment: 1,
          createdAt: 1,
          packageTitle: {
            $ifNull: [{ $arrayElemAt: ["$packageDoc.title", 0] }, "Catering Package"],
          },
        },
      },
    ])
    .toArray();
}
