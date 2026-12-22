import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { paramStr } from "../../utils/ids.js";
import {
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "./notifications.service.js";

const notificationsRouter = Router();

notificationsRouter.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const unreadOnly = req.query.unreadOnly === "true";
    const result = await listUserNotifications(req.authUser!.id, {
      page: req.query.page,
      limit: req.query.limit,
      unreadOnly,
    });
    res.json({ success: true, data: result });
  })
);

notificationsRouter.patch(
  "/read-all",
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await markAllNotificationsRead(req.authUser!.id);
    res.json({ success: true, data: result });
  })
);

notificationsRouter.patch(
  "/:id/read",
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = paramStr(req.params.id, "notification ID");
    const updated = await markNotificationRead(req.authUser!.id, id);
    res.json({ success: true, data: updated });
  })
);

export { notificationsRouter };
