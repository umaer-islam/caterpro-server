import type { NextFunction, Request, Response } from "express";
import type { UserRole } from "../types/models.js";
import { ForbiddenError, UnauthorizedError } from "../utils/errors.js";

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      next(new UnauthorizedError("Authentication required"));
      return;
    }

    if (!allowedRoles.includes(req.authUser.role)) {
      next(
        new ForbiddenError(
          `Access restricted to: ${allowedRoles.join(", ")}`
        )
      );
      return;
    }

    next();
  };
}
