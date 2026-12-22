import { getCollections } from "../../config/db.js";
import type { UserRole } from "../../types/models.js";
import { ConflictError, NotFoundError } from "../../utils/errors.js";
import { slugify, toObjectId } from "../../utils/ids.js";
import { recordAuditLog } from "../audit/audit.service.js";

export async function listCategories(includeInactive = false) {
  const { categories } = getCollections();
  const filter = includeInactive ? {} : { isActive: true };
  return categories.find(filter).sort({ name: 1 }).toArray();
}

export async function createCategory(
  actor: { id: string; role: UserRole },
  input: {
    name: string;
    description: string;
    imageUrl?: string;
    isActive?: boolean;
  },
  ipAddress?: string
) {
  const { categories } = getCollections();
  const slug = slugify(input.name);
  const existing = await categories.findOne({ slug });
  if (existing) {
    throw new ConflictError(`Category "${input.name}" already exists`);
  }

  const now = new Date();
  const doc = {
    name: input.name.trim(),
    slug,
    description: input.description.trim(),
    imageUrl: input.imageUrl,
    isActive: input.isActive ?? true,
    createdAt: now,
    updatedAt: now,
  };

  const result = await categories.insertOne(doc);
  const created = { ...doc, _id: result.insertedId };

  await recordAuditLog({
    actorId: actor.id,
    actorRole: actor.role,
    action: "CATEGORY_CREATED",
    targetType: "category",
    targetId: result.insertedId.toString(),
    details: { name: doc.name, slug },
    ipAddress,
  });

  return created;
}

export async function updateCategory(
  actor: { id: string; role: UserRole },
  categoryId: string,
  input: {
    name?: string;
    description?: string;
    imageUrl?: string;
    isActive?: boolean;
  },
  ipAddress?: string
) {
  const { categories } = getCollections();
  const _id = toObjectId(categoryId, "category ID");

  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (input.name !== undefined) {
    const nextSlug = slugify(input.name);
    updates.name = input.name.trim();
    updates.slug = nextSlug;
    const conflict = await categories.findOne({
      slug: nextSlug,
      _id: { $ne: _id },
    });
    if (conflict) {
      throw new ConflictError(`Another category with slug "${nextSlug}" exists`);
    }
  }
  if (input.description !== undefined) updates.description = input.description.trim();
  if (input.imageUrl !== undefined) updates.imageUrl = input.imageUrl;
  if (input.isActive !== undefined) updates.isActive = input.isActive;

  const updated = await categories.findOneAndUpdate(
    { _id },
    { $set: updates },
    { returnDocument: "after" }
  );

  if (!updated) {
    throw new NotFoundError("Category not found");
  }

  await recordAuditLog({
    actorId: actor.id,
    actorRole: actor.role,
    action: "CATEGORY_UPDATED",
    targetType: "category",
    targetId: categoryId,
    details: updates,
    ipAddress,
  });

  return updated;
}

export async function deleteCategory(
  actor: { id: string; role: UserRole },
  categoryId: string,
  ipAddress?: string
) {
  const { categories, packages } = getCollections();
  const _id = toObjectId(categoryId, "category ID");

  const linkedPackages = await packages.countDocuments({ categoryId: _id });
  if (linkedPackages > 0) {
    throw new ConflictError(
      "Cannot delete category with existing packages. Deactivate it instead."
    );
  }

  const deleted = await categories.findOneAndDelete({ _id });
  if (!deleted) {
    throw new NotFoundError("Category not found");
  }

  await recordAuditLog({
    actorId: actor.id,
    actorRole: actor.role,
    action: "CATEGORY_DELETED",
    targetType: "category",
    targetId: categoryId,
    details: { name: deleted.name },
    ipAddress,
  });

  return deleted;
}
