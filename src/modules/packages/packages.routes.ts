import { Router } from "express";
import { z } from "zod";
import { optionalAuth, requireAuth } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/role.middleware.js";
import { validateBody } from "../../middlewares/validate.middleware.js";
import type { PackageStatus } from "../../types/models.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { httpUrlSchema, paramStr } from "../../utils/ids.js";
import {
  createPackage,
  deletePackage,
  getPackageById,
  listManagerPackages,
  searchPackages,
  updatePackage,
} from "./packages.service.js";

const menuItemSchema = z.object({
  _id: z.string().optional(),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().min(2).max(300),
  imageUrl: httpUrlSchema.optional().or(z.literal("")),
  course: z.enum(["starter", "main", "dessert", "beverage", "side"]),
  dietaryTags: z.array(z.string().trim()).default([]),
  isSignature: z.boolean().default(false),
});

const createPackageSchema = z.object({
  categoryId: z.string().trim().min(1),
  title: z.string().trim().min(3).max(140),
  slug: z.string().trim().max(120).optional().or(z.literal("")),
  description: z.string().trim().min(10).max(2000),
  coverImage: httpUrlSchema,
  galleryImages: z.array(httpUrlSchema).max(8).optional(),
  pricePerPerson: z.number().positive().max(1000000),
  minGuests: z.number().int().min(1).max(100000),
  maxGuests: z.number().int().min(1).max(100000),
  eventTypes: z.array(z.string().trim().min(2)).min(1),
  dietaryTags: z.array(z.string().trim()).optional(),
  menuItems: z.array(menuItemSchema).min(1, "At least one menu item is required"),
  status: z.enum(["draft", "published", "archived"]).optional(),
});

const updatePackageSchema = createPackageSchema.partial();

const packagesRouter = Router();

packagesRouter.get(
  "/",
  optionalAuth,
  asyncHandler(async (req, res) => {
    const minPrice =
      req.query.minPrice !== undefined && req.query.minPrice !== ""
        ? Number(req.query.minPrice)
        : undefined;
    const maxPrice =
      req.query.maxPrice !== undefined && req.query.maxPrice !== ""
        ? Number(req.query.maxPrice)
        : undefined;

    const sortRaw = typeof req.query.sort === "string" ? req.query.sort : "newest";
    const sort = ["price_asc", "price_desc", "rating_desc", "newest"].includes(sortRaw)
      ? (sortRaw as "price_asc" | "price_desc" | "rating_desc" | "newest")
      : "newest";

    const includeAllStatuses =
      req.authUser?.role === "admin" && req.query.includeAll === "true";

    const statusParam =
      typeof req.query.status === "string" &&
      ["draft", "published", "archived"].includes(req.query.status)
        ? (req.query.status as PackageStatus)
        : undefined;

    const result = await searchPackages({
      search: typeof req.query.search === "string" ? req.query.search : undefined,
      category: typeof req.query.category === "string" ? req.query.category : undefined,
      minPrice: Number.isFinite(minPrice) ? minPrice : undefined,
      maxPrice: Number.isFinite(maxPrice) ? maxPrice : undefined,
      eventType: typeof req.query.eventType === "string" ? req.query.eventType : undefined,
      dietary: typeof req.query.dietary === "string" ? req.query.dietary : undefined,
      sort,
      page: req.query.page,
      limit: req.query.limit,
      status: statusParam,
      includeAllStatuses,
    });

    res.json({ success: true, data: result });
  })
);

packagesRouter.get(
  "/manager/mine",
  requireAuth,
  requireRole("manager", "admin"),
  asyncHandler(async (req, res) => {
    const result = await listManagerPackages(req.authUser!.id, {
      page: req.query.page,
      limit: req.query.limit,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
    });
    res.json({ success: true, data: result });
  })
);

packagesRouter.get(
  "/:id",
  optionalAuth,
  asyncHandler(async (req, res) => {
    const id = paramStr(req.params.id, "package ID");
    const pkg = await getPackageById(
      id,
      req.authUser ? { id: req.authUser.id, role: req.authUser.role } : undefined
    );
    res.json({ success: true, data: pkg });
  })
);

packagesRouter.post(
  "/",
  requireAuth,
  requireRole("manager", "admin"),
  validateBody(createPackageSchema),
  asyncHandler(async (req, res) => {
    const created = await createPackage(req.authUser!.id, req.body);
    res.status(201).json({ success: true, data: created });
  })
);

packagesRouter.patch(
  "/:id",
  requireAuth,
  requireRole("manager", "admin"),
  validateBody(updatePackageSchema),
  asyncHandler(async (req, res) => {
    const id = paramStr(req.params.id, "package ID");
    const updated = await updatePackage(
      { id: req.authUser!.id, role: req.authUser!.role },
      id,
      req.body,
      req.ip
    );
    res.json({ success: true, data: updated });
  })
);

packagesRouter.delete(
  "/:id",
  requireAuth,
  requireRole("manager", "admin"),
  asyncHandler(async (req, res) => {
    const id = paramStr(req.params.id, "package ID");
    const result = await deletePackage(
      { id: req.authUser!.id, role: req.authUser!.role },
      id,
      req.ip
    );
    res.json({ success: true, data: result });
  })
);

export { packagesRouter };
