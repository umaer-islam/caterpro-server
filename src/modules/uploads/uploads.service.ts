import { v2 as cloudinary } from "cloudinary";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/errors.js";

export function getCloudinaryUploadSignature(folder = "caterpro/packages") {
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
  const safeFolder = folder.startsWith("caterpro/") ? folder : "caterpro/packages";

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
