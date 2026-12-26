import { MongoServerError } from "mongodb";
import SSLCommerzPayment from "sslcommerz-lts";
import { getCollections } from "../../config/db.js";
import { env } from "../../config/env.js";
import type { BookingDoc, PaymentDoc } from "../../types/models.js";
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../utils/errors.js";
import { generateTranId, toObjectId } from "../../utils/ids.js";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination.js";
import { createNotification } from "../notifications/notifications.service.js";

function createSslCommerzClient(): SSLCommerzPayment {
  const isLive = !env.SSLCOMMERZ_IS_SANDBOX;
  return new SSLCommerzPayment(
    env.SSLCOMMERZ_STORE_ID,
    env.SSLCOMMERZ_STORE_PASSWD,
    isLive
  );
}

export function assertPaymentEligibility(
  booking: Pick<BookingDoc, "customerId" | "status" | "paymentStatus" | "totalAmount">,
  actorId: string
): void {
  if (booking.customerId !== actorId) {
    throw new ForbiddenError("You can only pay for your own bookings");
  }
  if (booking.status !== "Completed") {
    throw new BadRequestError(
      "Payment is available only after the catering service is Completed"
    );
  }
  if (booking.paymentStatus === "paid") {
    throw new ConflictError("This booking has already been paid");
  }
  if (!Number.isFinite(booking.totalAmount) || booking.totalAmount <= 0) {
    throw new BadRequestError("Invalid booking payment amount");
  }
}

export interface SslCommerzGatewayClient {
  initSession(params: Record<string, unknown>): Promise<{
    status?: string;
    GatewayPageURL?: string;
    failedreason?: string;
  }>;
  validateOrder(valId: string): Promise<{
    status?: string;
    tran_id?: string;
    val_id?: string;
    amount?: string | number;
    currency?: string;
    bank_tran_id?: string;
    card_type?: string;
    [key: string]: unknown;
  }>;
}

const defaultGatewayClient: SslCommerzGatewayClient = {
  async initSession(params) {
    const sslcz = createSslCommerzClient();
    const res = await sslcz.init(params);
    if (!res || typeof res !== "object") {
      throw new AppError("Failed to reach SSLCommerz payment gateway", 502, "GATEWAY_ERROR");
    }
    return res;
  },

  async validateOrder(valId) {
    const sslcz = createSslCommerzClient();
    const res = await sslcz.validate({ val_id: encodeURIComponent(valId) });
    if (!res || typeof res !== "object") {
      throw new AppError(
        "Failed to verify payment with SSLCommerz",
        502,
        "GATEWAY_VALIDATION_ERROR"
      );
    }
    return res;
  },
};

let gatewayClient: SslCommerzGatewayClient = defaultGatewayClient;

export function setPaymentGatewayClientForTesting(
  customClient: SslCommerzGatewayClient | null
): void {
  gatewayClient = customClient ?? defaultGatewayClient;
}

export async function initiatePayment(
  customer: { id: string; name: string; email: string; phone?: string },
  bookingId: string
) {
  if (!env.SSLCOMMERZ_STORE_ID || !env.SSLCOMMERZ_STORE_PASSWD) {
    throw new AppError(
      "SSLCommerz credentials are not configured on the server",
      503,
      "PAYMENT_CONFIG_MISSING"
    );
  }

  const { bookings, payments } = getCollections();
  const _bookingId = toObjectId(bookingId, "booking ID");

  const booking = await bookings.findOne({ _id: _bookingId });
  if (!booking) {
    throw new NotFoundError("Booking not found");
  }

  assertPaymentEligibility(booking, customer.id);

  const existingPaid = await payments.findOne({
    bookingId: booking._id!,
    status: "paid",
  });
  if (existingPaid) {
    throw new ConflictError("A verified successful payment already exists for this booking");
  }

  const tranId = generateTranId(booking.bookingCode);
  const now = new Date();
  // Retire any stale uncompleted initiated attempts for this booking so
  // callers cannot stack unbounded initiated records.
  await payments.updateMany(
    { bookingId: booking._id!, status: "initiated" },
    { $set: { status: "cancelled", updatedAt: now } }
  );
  const paymentDoc: Omit<PaymentDoc, "_id"> = {
    bookingId: booking._id!,
    bookingCode: booking.bookingCode,
    customerId: customer.id,
    managerId: booking.managerId,
    tranId,
    amount: booking.totalAmount,
    currency: "BDT",
    provider: "sslcommerz",
    status: "initiated",
    createdAt: now,
    updatedAt: now,
  };

  await payments.insertOne(paymentDoc);
  await bookings.updateOne(
    { _id: booking._id! },
    { $set: { paymentStatus: "pending", updatedAt: now } }
  );

  const payload: Record<string, unknown> = {
    total_amount: Number(booking.totalAmount.toFixed(2)),
    currency: "BDT",
    tran_id: tranId,
    success_url: `${env.SERVER_BASE_URL}/api/payments/success`,
    fail_url: `${env.SERVER_BASE_URL}/api/payments/fail`,
    cancel_url: `${env.SERVER_BASE_URL}/api/payments/cancel`,
    ipn_url: `${env.SERVER_BASE_URL}/api/payments/ipn`,
    shipping_method: "NO",
    num_of_item: 1,
    product_name: booking.packageSnapshot.title,
    product_category: booking.packageSnapshot.categoryName,
    product_profile: "non-physical-goods",
    cus_name: customer.name,
    cus_email: customer.email,
    cus_add1: booking.venueAddress,
    cus_city: "Dhaka",
    cus_postcode: "1000",
    cus_country: "Bangladesh",
    cus_phone: customer.phone || "01700000000",
    value_a: booking._id!.toString(),
    value_b: customer.id,
  };

  const gatewayRes = await gatewayClient.initSession(payload);
  if (gatewayRes.status !== "SUCCESS" || !gatewayRes.GatewayPageURL) {
    if (env.NODE_ENV !== "test") {
      console.error("[SSLCommerz Init Failed]", {
        isSandbox: env.SSLCOMMERZ_IS_SANDBOX,
        storeIdLength: env.SSLCOMMERZ_STORE_ID.length,
        status: gatewayRes.status,
        failedreason: gatewayRes.failedreason,
      });
    }
    await payments.updateOne(
      { tranId },
      {
        $set: {
          status: "failed",
          gatewayResponse: gatewayRes as Record<string, unknown>,
          updatedAt: new Date(),
        },
      }
    );
    await bookings.updateOne(
      { _id: booking._id!, paymentStatus: "pending" },
      { $set: { paymentStatus: "failed", updatedAt: new Date() } }
    );
    throw new AppError(
      gatewayRes.failedreason || "Unable to initiate SSLCommerz session",
      502,
      "PAYMENT_INIT_FAILED"
    );
  }

  return {
    tranId,
    amount: booking.totalAmount,
    currency: "BDT",
    gatewayUrl: gatewayRes.GatewayPageURL,
  };
}

export async function verifyAndFinalizeSuccess(tranId: string, valId: string) {
  const { bookings, payments } = getCollections();

  const payment = await payments.findOne({ tranId });
  if (!payment) {
    throw new NotFoundError("Payment transaction not found");
  }

  if (payment.status === "paid") {
    return payment;
  }

  const booking = await bookings.findOne({ _id: payment.bookingId });
  if (!booking) {
    throw new NotFoundError("Associated booking not found");
  }

  if (booking.status !== "Completed") {
    throw new ConflictError("Booking must be Completed before payment verification");
  }

  if (!valId || !valId.trim()) {
    throw new BadRequestError("Missing SSLCommerz validation ID");
  }

  const validation = await gatewayClient.validateOrder(valId);
  const validStatus =
    validation.status === "VALID" || validation.status === "VALIDATED";
  const validatedAmount = Number(validation.currency_amount ?? validation.amount);
  const amountMatches =
    Number.isFinite(validatedAmount) &&
    Math.abs(validatedAmount - payment.amount) < 0.01;
  const tranMatches =
    typeof validation.tran_id === "string" &&
    validation.tran_id === payment.tranId;
  const gatewayCurrency =
    (typeof validation.currency_type === "string" && validation.currency_type) ||
    (typeof validation.currency === "string" && validation.currency) ||
    "";
  const currencyMatches = gatewayCurrency.toUpperCase() === payment.currency;

  if (!validStatus || !amountMatches || !tranMatches || !currencyMatches) {
    const failedAt = new Date();
    const safeValidation = sanitizeGatewayPayload(validation);
    await payments.updateOne(
      { _id: payment._id, status: { $ne: "paid" } },
      {
        $set: {
          status: "failed",
          ...(safeValidation ? { gatewayResponse: safeValidation } : {}),
          updatedAt: failedAt,
        },
      }
    );
    await bookings.updateOne(
      { _id: booking._id!, paymentStatus: { $ne: "paid" } },
      { $set: { paymentStatus: "failed", updatedAt: failedAt } }
    );
    throw new BadRequestError("SSLCommerz server-side payment validation failed");
  }

  const now = new Date();
  const safeValidation = sanitizeGatewayPayload(validation);
  try {
    const updatedPayment = await payments.findOneAndUpdate(
      { _id: payment._id, status: { $ne: "paid" } },
      {
        $set: {
          status: "paid",
          valId,
          bankTranId:
            typeof validation.bank_tran_id === "string"
              ? validation.bank_tran_id
              : undefined,
          cardType:
            typeof validation.card_type === "string"
              ? validation.card_type
              : undefined,
          ...(safeValidation ? { gatewayResponse: safeValidation } : {}),
          verifiedAt: now,
          updatedAt: now,
        },
      },
      { returnDocument: "after" }
    );

    if (!updatedPayment) {
      return (await payments.findOne({ _id: payment._id }))!;
    }

    await bookings.updateOne(
      { _id: booking._id! },
      { $set: { paymentStatus: "paid", updatedAt: now } }
    );

    await Promise.all([
      createNotification({
        recipientId: booking.customerId,
        type: "payment_verified",
        title: "Payment Confirmed",
        message: `Your full payment of BDT ${payment.amount.toLocaleString()} for ${booking.bookingCode} is verified.`,
        link: "/dashboard/customer/payments",
      }),
      createNotification({
        recipientId: booking.managerId,
        type: "payment_verified",
        title: "Verified Payment Received",
        message: `Payment of BDT ${payment.amount.toLocaleString()} for ${booking.bookingCode} (${booking.packageSnapshot.title}) has been verified.`,
        link: "/dashboard/manager/revenue",
      }),
    ]);

    return updatedPayment;
  } catch (err) {
    if (err instanceof MongoServerError && err.code === 11000) {
      await payments.updateOne(
        { _id: payment._id },
        {
          $set: {
            status: "failed",
            gatewayResponse: { reason: "Duplicate paid booking rejected" },
            updatedAt: new Date(),
          },
        }
      );
      throw new ConflictError("Duplicate successful payment is prohibited");
    }
    throw err;
  }
}

function sanitizeGatewayPayload(
  rawPayload?: Record<string, unknown>
): Record<string, string | number | boolean> | undefined {
  if (!rawPayload || typeof rawPayload !== "object") {
    return undefined;
  }

  const sanitized: Record<string, string | number | boolean> = {};
  const entries = Object.entries(rawPayload);

  for (const [key, value] of entries) {
    if (Object.keys(sanitized).length >= 25) break;
    if (
      !key ||
      key.startsWith("$") ||
      key.includes(".") ||
      key === "__proto__" ||
      key === "constructor" ||
      key === "prototype"
    ) {
      continue;
    }

    if (typeof value === "string") {
      sanitized[key] = value.slice(0, 300);
    } else if (typeof value === "number" && Number.isFinite(value)) {
      sanitized[key] = value;
    } else if (typeof value === "boolean") {
      sanitized[key] = value;
    }
  }

  return sanitized;
}

export async function markPaymentOutcome(
  tranId: string,
  outcome: "failed" | "cancelled",
  rawPayload?: Record<string, unknown>
) {
  const { bookings, payments } = getCollections();
  const payment = await payments.findOne({ tranId });
  if (!payment || payment.status !== "initiated") {
    return payment;
  }

  const now = new Date();
  const safePayload = sanitizeGatewayPayload(rawPayload);
  await payments.updateOne(
    { _id: payment._id, status: "initiated" },
    {
      $set: {
        status: outcome,
        ...(safePayload ? { gatewayResponse: safePayload } : {}),
        updatedAt: now,
      },
    }
  );

  await bookings.updateOne(
    { _id: payment.bookingId, paymentStatus: "pending" },
    { $set: { paymentStatus: outcome, updatedAt: now } }
  );

  return payments.findOne({ _id: payment._id });
}

export async function listCustomerPayments(
  customerId: string,
  query: { page?: unknown; limit?: unknown }
) {
  const { payments } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 20, 50);

  const filter = { customerId };
  const [rawItems, total] = await Promise.all([
    payments
      .find(filter, { projection: { gatewayResponse: 0 } })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
    payments.countDocuments(filter),
  ]);

  const items = rawItems.map((doc) => {
    const safe = { ...doc };
    delete (safe as { gatewayResponse?: unknown }).gatewayResponse;
    return safe;
  });

  return { items, pagination: buildPaginationMeta(total, page, limit) };
}

export async function listManagerPayments(
  managerId: string,
  query: { page?: unknown; limit?: unknown }
) {
  const { payments } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 20, 50);

  const filter = { managerId, status: "paid" as const };
  const [items, total] = await Promise.all([
    payments
      .aggregate([
        { $match: filter },
        { $sort: { verifiedAt: -1, createdAt: -1 } },
        { $skip: skip },
        { $limit: limit },
        {
          $lookup: {
            from: "bookings",
            localField: "bookingId",
            foreignField: "_id",
            as: "bookingDoc",
          },
        },
        {
          $addFields: {
            customerName: {
              $ifNull: [{ $arrayElemAt: ["$bookingDoc.customerName", 0] }, "Customer"],
            },
            packageTitle: {
              $ifNull: [
                { $arrayElemAt: ["$bookingDoc.packageSnapshot.title", 0] },
                "Catering Package",
              ],
            },
          },
        },
        { $project: { bookingDoc: 0, gatewayResponse: 0 } },
      ])
      .toArray(),
    payments.countDocuments(filter),
  ]);

  return { items, pagination: buildPaginationMeta(total, page, limit) };
}

export async function listAdminPayments(query: {
  page?: unknown;
  limit?: unknown;
  status?: string;
}) {
  const { payments } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 20, 100);

  const filter: Record<string, unknown> = {};
  if (
    query.status &&
    ["initiated", "paid", "failed", "cancelled", "refunded"].includes(query.status)
  ) {
    filter.status = query.status;
  }

  const [items, total] = await Promise.all([
    payments
      .aggregate([
        { $match: filter },
        { $sort: { createdAt: -1 } },
        { $skip: skip },
        { $limit: limit },
        {
          $lookup: {
            from: "bookings",
            localField: "bookingId",
            foreignField: "_id",
            as: "bookingDoc",
          },
        },
        {
          $addFields: {
            customerName: {
              $ifNull: [{ $arrayElemAt: ["$bookingDoc.customerName", 0] }, "Customer"],
            },
            managerName: {
              $ifNull: [
                { $arrayElemAt: ["$bookingDoc.packageSnapshot.managerName", 0] },
                "Catering Partner",
              ],
            },
            packageTitle: {
              $ifNull: [
                { $arrayElemAt: ["$bookingDoc.packageSnapshot.title", 0] },
                "Catering Package",
              ],
            },
          },
        },
        { $project: { bookingDoc: 0, gatewayResponse: 0 } },
      ])
      .toArray(),
    payments.countDocuments(filter),
  ]);

  return { items, pagination: buildPaginationMeta(total, page, limit) };
}
