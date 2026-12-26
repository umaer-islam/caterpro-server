import type { ObjectId } from "mongodb";

export type UserRole = "customer" | "manager" | "admin";
export type UserStatus = "active" | "suspended";

export type MenuCourse = "starter" | "main" | "dessert" | "beverage" | "side";
export type PackageStatus = "draft" | "published" | "archived";

export type BookingStatus =
  | "Pending"
  | "Confirmed"
  | "Preparation"
  | "In Progress"
  | "Completed"
  | "Rejected"
  | "Cancelled";

export type PaymentStatus = "unpaid" | "pending" | "paid" | "failed" | "cancelled";
export type PaymentRecordStatus = "initiated" | "paid" | "failed" | "cancelled";

export interface UserDoc {
  _id: ObjectId | string;
  id?: string;
  name: string;
  email: string;
  emailVerified?: boolean;
  image?: string | null;
  role?: UserRole;
  status?: UserStatus;
  phone?: string;
  businessName?: string;
  businessDescription?: string;
  businessAddress?: string;
  businessImage?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface CategoryDoc {
  _id?: ObjectId;
  name: string;
  slug: string;
  description: string;
  imageUrl?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface EmbeddedMenuItem {
  _id: string;
  name: string;
  description: string;
  imageUrl?: string;
  course: MenuCourse;
  dietaryTags: string[];
  isSignature: boolean;
}

export interface PackageDoc {
  _id?: ObjectId;
  managerId: string;
  categoryId: ObjectId;
  title: string;
  slug: string;
  description: string;
  coverImage: string;
  galleryImages: string[];
  pricePerPerson: number;
  minGuests: number;
  maxGuests: number;
  eventTypes: string[];
  dietaryTags: string[];
  menuItems: EmbeddedMenuItem[];
  status: PackageStatus;
  ratingAverage: number;
  ratingCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface PackageSnapshot {
  packageId: string;
  title: string;
  coverImage: string;
  pricePerPerson: number;
  categoryId: string;
  categoryName: string;
  managerId: string;
  managerName: string;
  menuItems: EmbeddedMenuItem[];
}

export interface BookingStatusHistoryEntry {
  status: BookingStatus;
  changedBy: string;
  changedByRole: UserRole;
  note?: string;
  changedAt: Date;
}

export interface BookingDoc {
  _id?: ObjectId;
  bookingCode: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  managerId: string;
  packageId: ObjectId;
  packageSnapshot: PackageSnapshot;
  eventDate: string;
  eventTime: string;
  eventType: string;
  venueAddress: string;
  guestCount: number;
  pricePerPerson: number;
  totalAmount: number;
  specialNotes?: string;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  rejectionReason?: string;
  cancellationReason?: string;
  statusHistory: BookingStatusHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentDoc {
  _id?: ObjectId;
  bookingId: ObjectId;
  bookingCode: string;
  customerId: string;
  managerId: string;
  tranId: string;
  valId?: string;
  bankTranId?: string;
  amount: number;
  currency: string;
  provider: "sslcommerz";
  status: PaymentRecordStatus;
  cardType?: string;
  gatewayResponse?: Record<string, unknown>;
  verifiedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ReviewDoc {
  _id?: ObjectId;
  bookingId: ObjectId;
  packageId: ObjectId;
  customerId: string;
  customerName: string;
  managerId: string;
  rating: number;
  comment: string;
  createdAt: Date;
  updatedAt: Date;
}

export type NotificationType =
  | "booking_created"
  | "booking_status_updated"
  | "payment_verified"
  | "review_received"
  | "role_updated"
  | "manager_application_submitted"
  | "manager_application_reviewed"
  | "support_ticket_created"
  | "support_ticket_replied"
  | "support_complaint_assigned"
  | "support_ticket_updated"
  | "newsletter_subscribed"
  | "contact_inquiry"
  | "contact_inquiry_assigned";

export type SupportTicketCategory =
  | "booking"
  | "payment"
  | "package"
  | "account"
  | "complaint"
  | "technical"
  | "other";

export type SupportTicketPriority = "low" | "normal" | "high";

export type SupportTicketStatus =
  | "open"
  | "in_progress"
  | "awaiting_manager"
  | "resolved"
  | "closed";

export type ManagerReplyTarget = "admin" | "customer";

export type SupportMessageVisibility = "public" | "admin_manager";

export interface SupportMessage {
  _id: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  body: string;
  visibility: SupportMessageVisibility;
  recipientTarget: "all" | "admin" | "customer" | "manager";
  createdAt: Date;
}

export interface SupportTicketDoc {
  _id?: ObjectId;
  ticketCode: string;
  requesterId: string;
  requesterName: string;
  requesterEmail: string;
  requesterRole: Exclude<UserRole, "admin">;
  subject: string;
  description: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  bookingId?: ObjectId;
  bookingCode?: string;
  assignedManagerId?: string;
  assignedManagerName?: string;
  assignedBy?: string;
  assignedAt?: Date;
  managerReplyTarget?: ManagerReplyTarget;
  escalationNote?: string;
  messages: SupportMessage[];
  lastMessageAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type ManagerApplicationStatus = "pending" | "approved" | "rejected";

export interface ManagerApplicationDoc {
  _id?: ObjectId;
  userId: string;
  userName: string;
  userEmail: string;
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
  status: ManagerApplicationStatus;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewedAt?: Date;
  adminMessage?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface NotificationDoc {
  _id?: ObjectId;
  recipientId: string;
  type: NotificationType;
  title: string;
  message: string;
  link?: string;
  isRead: boolean;
  createdAt: Date;
}

export interface AuditLogDoc {
  _id?: ObjectId;
  actorId: string;
  actorRole: UserRole;
  action: string;
  targetType:
    | "user"
    | "category"
    | "package"
    | "booking"
    | "payment"
    | "manager_application"
    | "support_ticket"
    | "newsletter_subscriber"
    | "contact_inquiry";
  targetId: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
  createdAt: Date;
}

export type NewsletterSubscriberStatus = "active" | "unsubscribed";

export interface NewsletterSubscriberDoc {
  _id?: ObjectId;
  email: string;
  status: NewsletterSubscriberStatus;
  source: string;
  subscribedAt: Date;
  unsubscribedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type ContactInquiryTopic = "booking" | "partnership" | "billing" | "feedback";
export type ContactInquiryStatus = "new" | "in_progress" | "replied" | "archived";

export interface ContactInquiryDoc {
  _id?: ObjectId;
  refCode: string;
  name: string;
  email: string;
  topic: ContactInquiryTopic;
  eventDate?: string;
  guests?: number;
  message: string;
  status: ContactInquiryStatus;
  adminNote?: string;
  assignedManagerId?: string;
  assignedManagerName?: string;
  assignedAt?: Date;
  assignedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}
