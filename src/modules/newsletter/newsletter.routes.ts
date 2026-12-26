import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import { newsletterLimiter } from "../../middlewares/rateLimit.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { validateBody } from "../../middlewares/validate.middleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { paramStr } from "../../utils/ids.js";
import {
  deleteNewsletterSubscriber,
  listNewsletterSubscribers,
  subscribeNewsletter,
  updateNewsletterSubscriberStatus,
} from "./newsletter.service.js";

const subscribeSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address").max(180),
  source: z.string().trim().max(40).optional(),
});

const updateStatusSchema = z.object({
  status: z.enum(["active", "unsubscribed"]),
});

const newsletterRouter = Router();

newsletterRouter.post(
  "/subscribe",
  newsletterLimiter,
  validateBody(subscribeSchema),
  asyncHandler(async (req, res) => {
    const result = await subscribeNewsletter(req.body);
    res.status(result.alreadySubscribed ? 200 : 201).json({
      success: true,
      data: {
        subscribed: true,
        alreadySubscribed: result.alreadySubscribed,
        reactivated: result.reactivated,
      },
    });
  })
);

const adminNewsletterRouter = Router();

adminNewsletterRouter.use(requireAuth, requireRole("admin"));

adminNewsletterRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const result = await listNewsletterSubscribers({
      page: req.query.page,
      limit: req.query.limit,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      search: typeof req.query.search === "string" ? req.query.search : undefined,
    });
    res.json({ success: true, data: result });
  })
);

adminNewsletterRouter.patch(
  "/:id",
  validateBody(updateStatusSchema),
  asyncHandler(async (req, res) => {
    const id = paramStr(req.params.id, "subscriber ID");
    const updated = await updateNewsletterSubscriberStatus(
      id,
      req.body.status,
      req.authUser!,
      req.ip
    );
    res.json({ success: true, data: updated });
  })
);

adminNewsletterRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = paramStr(req.params.id, "subscriber ID");
    const result = await deleteNewsletterSubscriber(id, req.authUser!, req.ip);
    res.json({ success: true, data: result });
  })
);

export { newsletterRouter, adminNewsletterRouter };
