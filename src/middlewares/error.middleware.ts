import type { NextFunction, Request, Response } from "express";
import { MongoServerError } from "mongodb";
import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    error: {
      code: "ROUTE_NOT_FOUND",
      message: `Cannot ${req.method} ${req.originalUrl}`,
    },
  });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof MongoServerError && err.code === 11000) {
    res.status(409).json({
      success: false,
      error: {
        code: "DUPLICATE_KEY",
        message: "A conflicting record already exists.",
      },
    });
    return;
  }

  if (err instanceof Error && err.message.includes("not allowed by CORS policy")) {
    res.status(403).json({
      success: false,
      error: {
        code: "CORS_FORBIDDEN",
        message: err.message,
      },
    });
    return;
  }

  const message =
    env.NODE_ENV === "production"
      ? "An unexpected server error occurred"
      : err instanceof Error
        ? err.message
        : "Unknown error";

  if (env.NODE_ENV !== "test") {
    console.error("[CaterPro Error]", err);
  }

  res.status(500).json({
    success: false,
    error: {
      code: "INTERNAL_ERROR",
      message,
    },
  });
}
