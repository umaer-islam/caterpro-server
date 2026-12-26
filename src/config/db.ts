import { Db, MongoClient } from "mongodb";
import { env } from "./env.js";
import type {
  AuditLogDoc,
  BookingDoc,
  CategoryDoc,
  ContactInquiryDoc,
  ManagerApplicationDoc,
  NewsletterSubscriberDoc,
  NotificationDoc,
  PackageDoc,
  PaymentDoc,
  ReviewDoc,
  SupportTicketDoc,
  UserDoc,
} from "../types/models.js";

let client: MongoClient | null = null;
let database: Db | null = null;

export async function connectDb(uri: string = env.MONGODB_URI): Promise<Db> {
  if (database) {
    return database;
  }

  client = new MongoClient(uri, {
    maxPoolSize: 20,
    serverSelectionTimeoutMS: 10000,
  });

  await client.connect();
  database = client.db();
  await ensureIndexes(database);
  return database;
}

export function getDb(): Db {
  if (!database) {
    throw new Error("Database has not been initialized. Call connectDb() first.");
  }
  return database;
}

export function isDbInitialized(): boolean {
  return database !== null;
}

export function setDbForTesting(db: Db | null): void {
  database = db;
}

export async function closeDb(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
  }
  database = null;
}

export function getCollections(db: Db = getDb()) {
  return {
    users: db.collection<UserDoc>("user"),
    categories: db.collection<CategoryDoc>("categories"),
    packages: db.collection<PackageDoc>("packages"),
    bookings: db.collection<BookingDoc>("bookings"),
    payments: db.collection<PaymentDoc>("payments"),
    reviews: db.collection<ReviewDoc>("reviews"),
    notifications: db.collection<NotificationDoc>("notifications"),
    auditLogs: db.collection<AuditLogDoc>("audit_logs"),
    managerApplications: db.collection<ManagerApplicationDoc>("manager_applications"),
    supportTickets: db.collection<SupportTicketDoc>("support_tickets"),
    newsletterSubscribers: db.collection<NewsletterSubscriberDoc>("newsletter_subscribers"),
    contactInquiries: db.collection<ContactInquiryDoc>("contact_inquiries"),
  };
}

export async function ensureIndexes(db: Db): Promise<void> {
  const cols = getCollections(db);

  await Promise.all([
    cols.categories.createIndex({ slug: 1 }, { unique: true }),
    cols.categories.createIndex({ isActive: 1 }),

    cols.packages.createIndex({ slug: 1 }, { unique: true, sparse: true }),
    cols.packages.createIndex({ status: 1, categoryId: 1, pricePerPerson: 1 }),
    cols.packages.createIndex({ managerId: 1, status: 1 }),
    cols.packages.createIndex(
      { title: "text", description: "text", "menuItems.name": "text" },
      { name: "packages_text_search" }
    ),

    cols.bookings.createIndex({ bookingCode: 1 }, { unique: true }),
    cols.bookings.createIndex({ customerId: 1, createdAt: -1 }),
    cols.bookings.createIndex({ managerId: 1, status: 1, eventDate: 1 }),
    cols.bookings.createIndex({ packageId: 1 }),

    cols.payments.createIndex({ tranId: 1 }, { unique: true }),
    cols.payments.createIndex(
      { bookingId: 1 },
      {
        unique: true,
        partialFilterExpression: { status: "paid" },
        name: "unique_paid_booking_payment",
      }
    ),
    cols.payments.createIndex({ customerId: 1, createdAt: -1 }),
    cols.payments.createIndex({ managerId: 1, status: 1, verifiedAt: -1 }),

    cols.reviews.createIndex({ bookingId: 1 }, { unique: true }),
    cols.reviews.createIndex({ packageId: 1, createdAt: -1 }),

    cols.notifications.createIndex({ recipientId: 1, isRead: 1, createdAt: -1 }),

    cols.auditLogs.createIndex({ createdAt: -1 }),
    cols.auditLogs.createIndex({ actorId: 1, createdAt: -1 }),

    cols.managerApplications.createIndex({ userId: 1, createdAt: -1 }),
    cols.managerApplications.createIndex({ status: 1, createdAt: -1 }),
    cols.managerApplications.createIndex(
      { userId: 1 },
      {
        unique: true,
        partialFilterExpression: { status: "pending" },
        name: "unique_pending_manager_application",
      }
    ),

    cols.supportTickets.createIndex({ ticketCode: 1 }, { unique: true }),
    cols.supportTickets.createIndex({ requesterId: 1, updatedAt: -1 }),
    cols.supportTickets.createIndex({ assignedManagerId: 1, updatedAt: -1 }),
    cols.supportTickets.createIndex({ status: 1, updatedAt: -1 }),

    cols.newsletterSubscribers.createIndex({ email: 1 }, { unique: true }),
    cols.newsletterSubscribers.createIndex({ status: 1, createdAt: -1 }),
    cols.newsletterSubscribers.createIndex({ createdAt: -1 }),

    cols.contactInquiries.createIndex({ refCode: 1 }, { unique: true }),
    cols.contactInquiries.createIndex({ status: 1, createdAt: -1 }),
    cols.contactInquiries.createIndex({ assignedManagerId: 1, createdAt: -1 }),
    cols.contactInquiries.createIndex({ createdAt: -1 }),
  ]);
}
