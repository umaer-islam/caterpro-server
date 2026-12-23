import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { validateBody } from "../../middlewares/validate.middleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { paramStr } from "../../utils/ids.js";
import { createReview, listPackageReviews, listRecentReviews } from "./reviews.service.js";

const createReviewSchema = z.object({
  bookingId: z.string().trim().min(1),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(5).max(1000),
});

const reviewsRouter = Router();

reviewsRouter.get(
  "/recent",
  asyncHandler(async (req, res) => {
    const items = await listRecentReviews(Number(req.query.limit) || 6);
    res.json({ success: true, data: items });
  })
);

reviewsRouter.get(
  "/package/:packageId",
  asyncHandler(async (req, res) => {
    const packageId = paramStr(req.params.packageId, "package ID");
    const result = await listPackageReviews(packageId, {
      page: req.query.page,
      limit: req.query.limit,
    });
    res.json({ success: true, data: result });
  })
);

reviewsRouter.post(
  "/",
  requireAuth,
  requireRole("customer", "admin"),
  validateBody(createReviewSchema),
  asyncHandler(async (req, res) => {
    const created = await createReview(
      { id: req.authUser!.id, name: req.authUser!.name },
      req.body
    );
    res.status(201).json({ success: true, data: created });
  })
);

export { reviewsRouter };
