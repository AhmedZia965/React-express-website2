// Shared helpers for the Section 11 admin reports (financial report,
// entry/payment history lookup and the audit trail). Kept in utils so the
// three report controllers share one pagination, error and audit
// sanitization policy instead of drifting apart.

export const ENTRY_STATUSES = [
    "Draft",
    "Waiting",
    "Confirmed",
    "Withdrawn",
    "Expired"
];

export const INVOICE_STATUSES = [
    "Unpaid",
    "PartiallyPaid",
    "Paid",
    "Voided"
];

export const PAYMENT_STATUSES = [
    "Pending",
    "Verified",
    "Rejected",
    "Voided"
];

// Every entity type an audit record may point at. Mirrors the AuditLog
// model enum (Venue/Festival added for the Section 11 venue writes).
export const AUDIT_ENTITY_TYPES = [
    "Event",
    "EventRegistration",
    "Invoice",
    "Payment",
    "Refund",
    "TeamInvitation",
    "Evaluation",
    "CompetitionResult",
    "Appeal",
    "Attendance",
    "EventCancellation",
    "Venue",
    "Festival"
];

export const AUDIT_ACTOR_TYPES = ["User", "System"];

export const createReportError = (message, statusCode = 400, code) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    error.code = code;
    return error;
};

export const sendReportError = (res, error, fallbackMessage) => {
    if (error.statusCode) {
        return res.status(error.statusCode).json({
            success: false,
            code: error.code || "REPORT_ERROR",
            message: error.message
        });
    }
    console.error(fallbackMessage, error);
    return res.status(500).json({
        success: false,
        message: fallbackMessage
    });
};

// page/limit query parsing shared by the paginated report endpoints.
// Absent values fall back to the defaults; a supplied value must be a
// positive whole number (400 otherwise). limit is capped, not rejected,
// and the effective values are echoed back in the pagination object.
export const parsePagination = (
    query = {},
    { defaultLimit = 20, maxLimit = 100 } = {}
) => {
    const parse = (raw, fallback, label) => {
        if (raw === undefined || raw === null || raw === "") {
            return fallback;
        }
        const value = Number(raw);
        if (!Number.isSafeInteger(value) || value < 1) {
            throw createReportError(
                `${label} must be a positive whole number.`,
                400,
                "INVALID_PAGINATION"
            );
        }
        return value;
    };

    const page = parse(query.page, 1, "Page");
    const limit = Math.min(
        parse(query.limit, defaultLimit, "Limit"),
        maxLimit
    );
    return { page, limit };
};

export const paginationMeta = ({ page, limit, total }) => {
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
    return {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1 && totalPages > 0
    };
};

// Zero-filled status counter, e.g. { Draft: 0, Waiting: 2, ... }, so a
// report consumer never has to guess whether a missing key means zero.
export const zeroFilledCounts = (statuses) =>
    Object.fromEntries(statuses.map((status) => [status, 0]));

// --- Audit sanitization -------------------------------------------------
// Audit before/after/details are free-form snapshots written by many
// controllers. The admin audit view must never leak evaluation scores,
// appeal grounds, rosters, emails, passwords or tokens, even if an older
// (or future) writer stored them. Keys are dropped recursively when the
// normalized key names one of those things; allocation, payment,
// cancellation and ruling values (status, rank, criterion, reasons,
// amounts, references, venue/session/judge ids, refund totals) survive.
const SENSITIVE_KEY_PARTS = [
    "score",
    "grounds",
    "members",
    "participants",
    "roster",
    "email",
    "password",
    "token",
    "secret",
    "authorization"
];

const SENSITIVE_KEYS = new Set([
    "design",
    "execution",
    "impact",
    "weightedtotal",
    "criterionaverage",
    "criterionaverages",
    "rankings",
    "excludedteams"
]);

const isSensitiveKey = (key) => {
    const normalized = String(key).toLowerCase().replace(/[^a-z0-9]/g, "");
    if (SENSITIVE_KEYS.has(normalized)) return true;
    return SENSITIVE_KEY_PARTS.some((part) => normalized.includes(part));
};

const EMAIL_PATTERN = /[^\s@]+@[^\s@]+\.[^\s@]+/g;

export const sanitizeAuditValue = (value) => {
    if (value === null || value === undefined) return value ?? null;
    if (value instanceof Date) return value;
    if (typeof value === "string") {
        // Defense in depth: an email embedded in a free-text value (for
        // example a stored actor label) is redacted, not echoed.
        return value.replace(EMAIL_PATTERN, "[redacted]");
    }
    if (typeof value !== "object") return value;
    // ObjectIds (and any BSON scalar) serialize to their string form.
    if (value._bsontype || value.constructor?.name === "ObjectId") {
        return String(value);
    }
    if (Array.isArray(value)) {
        return value.map((item) => sanitizeAuditValue(item));
    }
    const sanitized = {};
    for (const [key, entry] of Object.entries(value)) {
        if (isSensitiveKey(key)) continue;
        sanitized[key] = sanitizeAuditValue(entry);
    }
    return sanitized;
};

// One audit row for the admin trail / entry history. `event` and `actor`
// are already-resolved { id, name/code, ... } summaries or null (the raw
// ids are always preserved alongside, so a deleted event or user still
// leaves a traceable record).
export const formatAuditLog = (log, { event = null, actor = null } = {}) => {
    const storedLabel = log.actorLabel || null;
    const safeLabel = storedLabel && storedLabel.includes("@")
        ? null
        : storedLabel;
    const actorLabel = log.actorType === "System"
        ? "System"
        : safeLabel || actor?.name || null;

    return {
        id: String(log._id),
        _id: log._id,
        action: log.action,
        entityType: log.entityType,
        entityId: log.entity ? String(log.entity) : null,
        entity: log.entity ? String(log.entity) : null,
        eventId: log.event ? String(log.event) : null,
        event,
        actorType: log.actorType,
        actorId: log.actor ? String(log.actor) : null,
        actor,
        actorLabel,
        occurredAt: log.occurredAt,
        before: sanitizeAuditValue(log.before ?? null),
        after: sanitizeAuditValue(log.after ?? null),
        details: sanitizeAuditValue(log.details ?? null),
        createdAt: log.createdAt || null,
        updatedAt: log.updatedAt || null
    };
};
