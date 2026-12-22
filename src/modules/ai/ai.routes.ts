import { Router } from "express";
import { z } from "zod";
import { aiLimiter } from "../../middlewares/rateLimit.middleware.js";
import { validateBody } from "../../middlewares/validate.middleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { recommendCateringPackages } from "./ai.service.js";

const recommendSchema = z.object({
  message: z.string().trim().min(2).max(1000),
  eventType: z.string().trim().max(60).optional(),
  guestCount: z.coerce.number().int().min(1).max(100000).optional(),
  budgetTotal: z.coerce.number().positive().optional(),
  budgetPerPerson: z.coerce.number().positive().optional(),
  dietaryPreferences: z.array(z.string().trim().max(40)).max(10).optional(),
});

const aiRouter = Router();

aiRouter.post(
  "/recommend",
  aiLimiter,
  validateBody(recommendSchema),
  asyncHandler(async (req, res) => {
    const result = await recommendCateringPackages(req.body);
    res.json({ success: true, data: result });
  })
);

export { aiRouter };
