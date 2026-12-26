import { getCollections } from "../../config/db.js";
import type { AuditLogDoc, UserRole } from "../../types/models.js";
import { escapeRegex } from "../../utils/ids.js";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination.js";

export interface RecordAuditInput {
  actorId: string;
  actorRole: UserRole;
  action: string;
  targetType: AuditLogDoc["targetType"];
  targetId: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
}

export async function recordAuditLog(input: RecordAuditInput): Promise<void> {
  const { auditLogs } = getCollections();
  await auditLogs.insertOne({
    actorId: input.actorId,
    actorRole: input.actorRole,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    details: input.details,
    ipAddress: input.ipAddress,
    createdAt: new Date(),
  });
}

export async function listAuditLogs(query: {
  page?: unknown;
  limit?: unknown;
  targetType?: string;
  action?: string;
}) {
  const { auditLogs } = getCollections();
  const { page, limit, skip } = parsePagination(query.page, query.limit, 20, 100);

  const filter: Record<string, unknown> = {};
  if (query.targetType) {
    filter.targetType = query.targetType;
  }
  if (query.action && query.action.trim()) {
    filter.action = {
      $regex: escapeRegex(query.action.trim().slice(0, 80)),
      $options: "i",
    };
  }

  const [items, total] = await Promise.all([
    auditLogs.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    auditLogs.countDocuments(filter),
  ]);

  return {
    items,
    pagination: buildPaginationMeta(total, page, limit),
  };
}
