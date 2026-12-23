import { Router } from "express";
import { z } from "zod";
import { optionalAuth, requireAuth } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { validateBody } from "../../middlewares/validate.middleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { httpUrlSchema, paramStr } from "../../utils/ids.js";
import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from "./categories.service.js";

const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().min(5).max(400),
  imageUrl: httpUrlSchema.optional(),
  isActive: z.boolean().optional(),
});

const updateCategorySchema = createCategorySchema.partial();

const categoriesRouter = Router();

categoriesRouter.get(
  "/",
  optionalAuth,
  asyncHandler(async (req, res) => {
    const includeInactive =
      req.query.includeInactive === "true" && req.authUser?.role === "admin";
    const items = await listCategories(includeInactive);
    res.json({ success: true, data: items });
  })
);

categoriesRouter.post(
  "/",
  requireAuth,
  requireRole("admin"),
  validateBody(createCategorySchema),
  asyncHandler(async (req, res) => {
    const created = await createCategory(
      { id: req.authUser!.id, role: req.authUser!.role },
      req.body,
      req.ip
    );
    res.status(201).json({ success: true, data: created });
  })
);

categoriesRouter.patch(
  "/:id",
  requireAuth,
  requireRole("admin"),
  validateBody(updateCategorySchema),
  asyncHandler(async (req, res) => {
    const id = paramStr(req.params.id, "category ID");
    const updated = await updateCategory(
      { id: req.authUser!.id, role: req.authUser!.role },
      id,
      req.body,
      req.ip
    );
    res.json({ success: true, data: updated });
  })
);

categoriesRouter.delete(
  "/:id",
  requireAuth,
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const id = paramStr(req.params.id, "category ID");
    const deleted = await deleteCategory(
      { id: req.authUser!.id, role: req.authUser!.role },
      id,
      req.ip
    );
    res.json({ success: true, data: deleted });
  })
);

export { categoriesRouter };
