import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import { validateBody } from "../../middlewares/validate.middleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { getCloudinaryUploadSignature } from "./uploads.service.js";

const signatureSchema = z.object({
  folder: z.enum(["caterpro/packages", "caterpro/avatars", "caterpro/categories"]).optional(),
});

const uploadsRouter = Router();

uploadsRouter.post(
  "/signature",
  requireAuth,
  validateBody(signatureSchema),
  asyncHandler(async (req, res) => {
    const data = getCloudinaryUploadSignature(req.body.folder, req.authUser!.role);
    res.json({ success: true, data });
  })
);

export { uploadsRouter };
