import { ObjectId, type Sort } from "mongodb";
import { getCollections } from "../../config/db.js";
import type {
  EmbeddedMenuItem,
  PackageDoc,
  PackageStatus,
  UserRole,
} from "../../types/models.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../utils/errors.js";
import { isValidObjectId, slugify, toObjectId } from "../../utils/ids.js";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination.js";
import { recordAuditLog } from "../audit/audit.service.js";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeMenuItems(
  items: Array<Omit<EmbeddedMenuItem, "_id"> & { _id?: string }>
): EmbeddedMenuItem[] {
  return items.map((item) => ({
    _id: item._id && item._id.trim() ? item._id.trim() : new ObjectId().toString(),
    name: item.name.trim(),
    description: item.description.trim(),
    ...(item.imageUrl && item.imageUrl.trim() ? { imageUrl: item.imageUrl.trim() } : {}),
    course: item.course,
    dietaryTags: item.dietaryTags.map((t) => t.trim().toLowerCase()).filter(Boolean),
    isSignature: Boolean(item.isSignature),
  }));
}

export interface SearchPackagesParams {
  search?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  eventType?: string;
  dietary?: string;
  sort?: "price_asc" | "price_desc" | "rating_desc" | "newest";
  page?: unknown;
  limit?: unknown;
  status?: PackageStatus;
  includeAllStatuses?: boolean;
}

export async function searchPackages(params: SearchPackagesParams) {
  const { packages, categories } = getCollections();
  const { page, limit, skip } = parsePagination(params.page, params.limit, 12, 50);

  const filter: Record<string, unknown> = {};

  if (!params.includeAllStatuses) {
    filter.status = "published";
  } else if (params.status) {
    filter.status = params.status;
  }

  if (params.search && params.search.trim()) {
    const safeRegex = { $regex: escapeRegex(params.search.trim()), $options: "i" };
    filter.$or = [
      { title: safeRegex },
      { description: safeRegex },
      { "menuItems.name": safeRegex },
    ];
  }

  if (params.category && params.category.trim()) {
    const catParam = params.category.trim();
    if (isValidObjectId(catParam)) {
      filter.categoryId = new ObjectId(catParam);
    } else {
      const catDoc = await categories.findOne({ slug: catParam.toLowerCase() });
      if (!catDoc) {
        return {
          items: [],
          pagination: buildPaginationMeta(0, page, limit),
        };
      }
      filter.categoryId = catDoc._id;
    }
  }

  if (params.minPrice !== undefined || params.maxPrice !== undefined) {
    const priceFilter: Record<string, number> = {};
    if (params.minPrice !== undefined && Number.isFinite(params.minPrice)) {
      priceFilter.$gte = params.minPrice;
    }
    if (params.maxPrice !== undefined && Number.isFinite(params.maxPrice)) {
      priceFilter.$lte = params.maxPrice;
    }
    if (Object.keys(priceFilter).length > 0) {
      filter.pricePerPerson = priceFilter;
    }
  }

  if (params.eventType && params.eventType.trim()) {
    filter.eventTypes = params.eventType.trim().toLowerCase();
  }

  if (params.dietary && params.dietary.trim()) {
    filter.dietaryTags = params.dietary.trim().toLowerCase();
  }

  let sortStage: Sort = { createdAt: -1 };
  switch (params.sort) {
    case "price_asc":
      sortStage = { pricePerPerson: 1, createdAt: -1 };
      break;
    case "price_desc":
      sortStage = { pricePerPerson: -1, createdAt: -1 };
      break;
    case "rating_desc":
      sortStage = { ratingAverage: -1, ratingCount: -1, createdAt: -1 };
      break;
    default:
      sortStage = { createdAt: -1 };
      break;
  }

  const pipeline = [
    { $match: filter },
    { $sort: sortStage },
    { $skip: skip },
    { $limit: limit },
    {
      $lookup: {
        from: "categories",
        localField: "categoryId",
        foreignField: "_id",
        as: "categoryDoc",
      },
    },
    {
      $addFields: {
        categoryName: {
          $ifNull: [{ $arrayElemAt: ["$categoryDoc.name", 0] }, "Uncategorized"],
        },
        categorySlug: {
          $ifNull: [{ $arrayElemAt: ["$categoryDoc.slug", 0] }, ""],
        },
      },
    },
    { $project: { categoryDoc: 0 } },
  ];

  const [items, total] = await Promise.all([
    packages.aggregate(pipeline).toArray(),
    packages.countDocuments(filter),
  ]);

  return {
    items,
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function listManagerPackages(
  managerId: string,
  query: { page?: unknown; limit?: unknown; status?: string }
) {
  const { packages } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 20, 50);

  const filter: Record<string, unknown> = { managerId };
  if (query.status && ["draft", "published", "archived"].includes(query.status)) {
    filter.status = query.status;
  }

  const [items, total] = await Promise.all([
    packages
      .aggregate([
        { $match: filter },
        { $sort: { updatedAt: -1 } },
        { $skip: skip },
        { $limit: limit },
        {
          $lookup: {
            from: "categories",
            localField: "categoryId",
            foreignField: "_id",
            as: "categoryDoc",
          },
        },
        {
          $addFields: {
            categoryName: {
              $ifNull: [{ $arrayElemAt: ["$categoryDoc.name", 0] }, "Uncategorized"],
            },
          },
        },
        { $project: { categoryDoc: 0 } },
      ])
      .toArray(),
    packages.countDocuments(filter),
  ]);

  return {
    items,
    pagination: buildPaginationMeta(total, page, limit),
  };
}

export async function getPackageById(idOrSlug: string, viewer?: { id: string; role: UserRole }) {
  const { packages, categories, users, reviews } = getCollections();
  const key = idOrSlug.trim();
  const filter = isValidObjectId(key)
    ? { _id: new ObjectId(key) }
    : { slug: key.toLowerCase() };

  const pkg = await packages.findOne(filter);
  if (!pkg) {
    throw new NotFoundError("Catering package not found");
  }

  const canViewNonPublished =
    viewer && (viewer.role === "admin" || pkg.managerId === viewer.id);
  if (pkg.status !== "published" && !canViewNonPublished) {
    throw new NotFoundError("Catering package not found");
  }

  const [category, manager, recentReviews] = await Promise.all([
    categories.findOne({ _id: pkg.categoryId }),
    users.findOne({
      $or: [
        { id: pkg.managerId },
        ...(isValidObjectId(pkg.managerId) ? [{ _id: new ObjectId(pkg.managerId) }] : []),
      ],
    }),
    reviews.find({ packageId: pkg._id }).sort({ createdAt: -1 }).limit(10).toArray(),
  ]);

  return {
    ...pkg,
    categoryName: category?.name ?? "Uncategorized",
    categorySlug: category?.slug ?? "",
    managerName: manager?.businessName || manager?.name || "CaterPro Partner",
    recentReviews,
  };
}

export interface CreatePackageInput {
  categoryId: string;
  title: string;
  slug?: string;
  description: string;
  coverImage: string;
  galleryImages?: string[];
  pricePerPerson: number;
  minGuests: number;
  maxGuests: number;
  eventTypes: string[];
  dietaryTags?: string[];
  menuItems: Array<Omit<EmbeddedMenuItem, "_id"> & { _id?: string }>;
  status?: PackageStatus;
}

async function resolvePackageSlug(
  requestedSlug: string | undefined,
  title: string,
  excludeId?: ObjectId
): Promise<string> {
  const { packages } = getCollections();
  const trimmed = requestedSlug?.trim();

  if (trimmed) {
    const normalized = slugify(trimmed);
    if (!normalized || normalized.length < 3) {
      throw new BadRequestError(
        "Custom slug must contain at least 3 letters or numbers."
      );
    }
    if (isValidObjectId(normalized)) {
      throw new BadRequestError(
        "Custom slug cannot match a MongoDB ObjectId format."
      );
    }
    const existing = await packages.findOne({
      slug: normalized,
      ...(excludeId ? { _id: { $ne: excludeId } } : {}),
    });
    if (existing) {
      throw new ConflictError(
        "This package slug is already in use. Please choose another."
      );
    }
    return normalized;
  }

  const baseSlug = slugify(title) || "catering-package";
  const taken = await packages.findOne({
    slug: baseSlug,
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  });
  return taken ? `${baseSlug}-${Date.now().toString(36)}` : baseSlug;
}

export async function createPackage(managerId: string, input: CreatePackageInput) {
  const { packages, categories } = getCollections();

  if (input.maxGuests < input.minGuests) {
    throw new BadRequestError("Maximum guests must be greater than or equal to minimum guests");
  }

  const categoryObjId = toObjectId(input.categoryId, "category ID");
  const category = await categories.findOne({ _id: categoryObjId });
  if (!category || !category.isActive) {
    throw new BadRequestError("Selected category does not exist or is inactive");
  }

  const now = new Date();
  const slug = await resolvePackageSlug(input.slug, input.title);

  const doc: Omit<PackageDoc, "_id"> = {
    managerId,
    categoryId: categoryObjId,
    title: input.title.trim(),
    slug,
    description: input.description.trim(),
    coverImage: input.coverImage,
    galleryImages: input.galleryImages ?? [],
    pricePerPerson: Number(input.pricePerPerson),
    minGuests: input.minGuests,
    maxGuests: input.maxGuests,
    eventTypes: input.eventTypes.map((e) => e.trim().toLowerCase()).filter(Boolean),
    dietaryTags: (input.dietaryTags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
    menuItems: normalizeMenuItems(input.menuItems),
    status: input.status ?? "published",
    ratingAverage: 0,
    ratingCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  try {
    const result = await packages.insertOne(doc);
    return { ...doc, _id: result.insertedId };
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      throw new ConflictError(
        "This package slug is already in use. Please choose another."
      );
    }
    throw err;
  }
}

export async function updatePackage(
  actor: { id: string; role: UserRole },
  packageId: string,
  input: Partial<CreatePackageInput>,
  ipAddress?: string
) {
  const { packages, categories } = getCollections();
  const _id = toObjectId(packageId, "package ID");

  const existing = await packages.findOne({ _id });
  if (!existing) {
    throw new NotFoundError("Catering package not found");
  }

  if (actor.role !== "admin" && existing.managerId !== actor.id) {
    throw new ForbiddenError("You can only modify your own catering packages");
  }

  const nextMin = input.minGuests ?? existing.minGuests;
  const nextMax = input.maxGuests ?? existing.maxGuests;
  if (nextMax < nextMin) {
    throw new BadRequestError("Maximum guests must be greater than or equal to minimum guests");
  }

  const updates: Record<string, unknown> = { updatedAt: new Date() };

  if (input.categoryId !== undefined) {
    const categoryObjId = toObjectId(input.categoryId, "category ID");
    const cat = await categories.findOne({ _id: categoryObjId });
    if (!cat) {
      throw new BadRequestError("Selected category not found");
    }
    updates.categoryId = categoryObjId;
  }
  if (input.title !== undefined) updates.title = input.title.trim();
  if (input.slug !== undefined && input.slug.trim() !== "") {
    updates.slug = await resolvePackageSlug(
      input.slug,
      input.title ?? existing.title,
      _id
    );
  }
  if (input.description !== undefined) updates.description = input.description.trim();
  if (input.coverImage !== undefined) updates.coverImage = input.coverImage;
  if (input.galleryImages !== undefined) updates.galleryImages = input.galleryImages;
  if (input.pricePerPerson !== undefined) updates.pricePerPerson = Number(input.pricePerPerson);
  if (input.minGuests !== undefined) updates.minGuests = input.minGuests;
  if (input.maxGuests !== undefined) updates.maxGuests = input.maxGuests;
  if (input.eventTypes !== undefined) {
    updates.eventTypes = input.eventTypes.map((e) => e.trim().toLowerCase()).filter(Boolean);
  }
  if (input.dietaryTags !== undefined) {
    updates.dietaryTags = input.dietaryTags.map((t) => t.trim().toLowerCase()).filter(Boolean);
  }
  if (input.menuItems !== undefined) {
    updates.menuItems = normalizeMenuItems(input.menuItems);
  }
  if (input.status !== undefined) updates.status = input.status;

  let updated;
  try {
    updated = await packages.findOneAndUpdate(
      { _id },
      { $set: updates },
      { returnDocument: "after" }
    );
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      throw new ConflictError(
        "This package slug is already in use. Please choose another."
      );
    }
    throw err;
  }

  if (actor.role === "admin" && existing.managerId !== actor.id) {
    await recordAuditLog({
      actorId: actor.id,
      actorRole: actor.role,
      action: "PACKAGE_MODERATED",
      targetType: "package",
      targetId: packageId,
      details: { updatedFields: Object.keys(updates), status: updates.status },
      ipAddress,
    });
  }

  return updated;
}

export async function deletePackage(
  actor: { id: string; role: UserRole },
  packageId: string,
  ipAddress?: string
) {
  const { packages, bookings } = getCollections();
  const _id = toObjectId(packageId, "package ID");

  const existing = await packages.findOne({ _id });
  if (!existing) {
    throw new NotFoundError("Catering package not found");
  }

  if (actor.role !== "admin" && existing.managerId !== actor.id) {
    throw new ForbiddenError("You can only delete your own catering packages");
  }

  const bookingCount = await bookings.countDocuments({ packageId: _id });
  if (bookingCount > 0) {
    throw new ConflictError(
      "Cannot delete a package that has existing bookings. Archive it instead."
    );
  }

  await packages.deleteOne({ _id });

  if (actor.role === "admin") {
    await recordAuditLog({
      actorId: actor.id,
      actorRole: actor.role,
      action: "PACKAGE_DELETED",
      targetType: "package",
      targetId: packageId,
      details: { title: existing.title, managerId: existing.managerId },
      ipAddress,
    });
  }

  return { deleted: true, id: packageId };
}
