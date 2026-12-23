import { v2 as cloudinary } from "cloudinary";
import { env } from "../../config/env.js";
import type { UserRole } from "../../types/models.js";
import { AppError, ForbiddenError } from "../../utils/errors.js";

export function getCloudinaryUploadSignature(
  folder?: string,
  role: UserRole = "customer"
) {
  const defaultFolder =
    role === "customer" ? "caterpro/avatars" : "caterpro/packages";
  const requestedFolder = folder ?? defaultFolder;
  const safeFolder = requestedFolder.startsWith("caterpro/")
    ? requestedFolder
    : defaultFolder;

  if (safeFolder === "caterpro/categories" && role !== "admin") {
    throw new ForbiddenError("Only administrators can upload category images");
  }
  if (
    safeFolder === "caterpro/packages" &&
    role !== "manager" &&
    role !== "admin"
  ) {
    throw new ForbiddenError(
      "Only catering managers or administrators can upload package images"
    );
  }

  if (
    !env.CLOUDINARY_CLOUD_NAME ||
    !env.CLOUDINARY_API_KEY ||
    !env.CLOUDINARY_API_SECRET
  ) {
    throw new AppError(
      "Cloudinary credentials are not configured on the server",
      503,
      "CLOUDINARY_CONFIG_MISSING"
    );
  }

  const timestamp = Math.round(Date.now() / 1000);

  const signature = cloudinary.utils.api_sign_request(
    { timestamp, folder: safeFolder },
    env.CLOUDINARY_API_SECRET
  );

  return {
    timestamp,
    signature,
    folder: safeFolder,
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY,
  };
}
