import { rateLimit } from "express-rate-limit";

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: (req) => req.path === "/health",
  message: {
    success: false,
    error: {
      code: "RATE_LIMIT_EXCEEDED",
      message: "Too many requests. Please try again shortly.",
    },
  },
});

export const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: "AI_RATE_LIMIT_EXCEEDED",
      message: "Too many CaterPro Assistant requests. Please wait a minute.",
    },
  },
});

export const paymentInitLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: "PAYMENT_RATE_LIMIT_EXCEEDED",
      message: "Too many payment attempts. Please wait a few minutes.",
    },
  },
});

export const paymentCallbackLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: "PAYMENT_CALLBACK_RATE_LIMIT",
      message: "Too many payment callback requests.",
    },
  },
});

export const supportTicketLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: "SUPPORT_RATE_LIMIT_EXCEEDED",
      message: "Too many support tickets submitted. Please try again later.",
    },
  },
});

export const managerApplicationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: "APPLICATION_RATE_LIMIT_EXCEEDED",
      message: "Too many manager applications submitted. Please try again later.",
    },
  },
});

export const newsletterLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: "NEWSLETTER_RATE_LIMIT_EXCEEDED",
      message: "Too many newsletter subscription attempts. Please try again later.",
    },
  },
});

export const contactInquiryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: "INQUIRY_RATE_LIMIT_EXCEEDED",
      message: "Too many contact messages submitted. Please wait a few minutes and try again.",
    },
  },
});
