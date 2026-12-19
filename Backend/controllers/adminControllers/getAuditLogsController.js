import mongoose from "mongoose";

import AuditLog from "../../models/AuditLog.js";
import Event from "../../models/Event.js";
import User from "../../models/User.js";
import {
    AUDIT_ACTOR_TYPES,
    AUDIT_ENTITY_TYPES,
    createReportError,
    formatAuditLog,
    paginationMeta,
    parsePagination,
    sendReportError
} from "../../utils/adminReports.js";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

// from/to accept a full timestamp or a festival-local (PKT) calendar day.
// A date-only `from` starts at PKT midnight; a date-only `to` covers the
// whole PKT day (exclusive next midnight). Timestamps are inclusive.
const parseDateBound = (raw, label, isEnd) => {
    if (!raw) return null;
    const value = String(raw).trim();
    if (!value) return null;

    if (DATE_ONLY.test(value)) {
        const [year, month, day] = value.split("-").map(Number);
        const probe = new Date(Date.UTC(year, month - 1, day));
        const start = new Date(`${value}T00:00:00+05:00`);
        if (
            Number.isNaN(start.getTime()) ||
            probe.getUTCFullYear() !== year ||
            probe.getUTCMonth() !== month - 1 ||
            probe.getUTCDate() !== day
        ) {
            throw createReportError(
                `Invalid ${label} date.`,
                400,
                "INVALID_DATE_RANGE"
            );
        }
        return isEnd
            ? { date: new Date(start.getTime() + 24 * 60 * 60 * 1000), exclusive: true }
            : { date: start, exclusive: false };
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        throw createReportError(
            `Invalid ${label} date.`,
            400,
            "INVALID_DATE_RANGE"
        );
    }
    return { date, exclusive: false };
};

const canonicalEnum = (raw, values, label, code) => {
    if (raw === undefined || raw === null || String(raw).trim() === "") {
        return null;
    }
    const match = values.find(
        (value) => value.toLowerCase() === String(raw).trim().toLowerCase()
    );
    if (!match) {
        throw createReportError(
            `${label} must be one of: ${values.join(", ")}.`,
            400,
            code
        );
    }
    return match;
};

// GET /api/admin/audit?eventId=&action=&entityType=&actorType=&from=&to=
//     &page=&limit=
//
// Admin-only (router level). eventId and action filter jointly. A
// well-formed eventId with no matching event is not a 404: audit records
// deliberately outlive deleted draft events, so their trail stays
// retrievable. An unknown action simply matches nothing. Rows are
// sanitized (see utils/adminReports) and newest first. The actions
// catalogue counts distinct actions for the selected event (globally when
// no event is selected) so a filter dropdown stays stable while other
// filters change; globalActions always carries the unscoped catalogue.
const getAuditLogs = async (req, res) => {
    try {
        const eventId = req.query.eventId
            ? String(req.query.eventId).trim()
            : null;
        if (eventId && !mongoose.Types.ObjectId.isValid(eventId)) {
            throw createReportError(
                "Invalid event ID.",
                400,
                "INVALID_EVENT_ID"
            );
        }

        const action = req.query.action
            ? String(req.query.action).trim()
            : null;
        if (action && !/^[A-Za-z][A-Za-z0-9]*$/.test(action)) {
            throw createReportError(
                "Invalid audit action.",
                400,
                "INVALID_ACTION"
            );
        }

        const entityType = canonicalEnum(
            req.query.entityType,
            AUDIT_ENTITY_TYPES,
            "Entity type",
            "INVALID_ENTITY_TYPE"
        );
        const actorType = canonicalEnum(
            req.query.actorType,
            AUDIT_ACTOR_TYPES,
            "Actor type",
            "INVALID_ACTOR_TYPE"
        );

        const from = parseDateBound(req.query.from, "from", false);
        const to = parseDateBound(req.query.to, "to", true);
        if (
            from && to &&
            (to.exclusive ? from.date >= to.date : from.date > to.date)
        ) {
            throw createReportError(
                "The from date must not be after the to date.",
                400,
                "INVALID_DATE_RANGE"
            );
        }

        const { page, limit } = parsePagination(req.query, {
            defaultLimit: 50,
            maxLimit: 100
        });

        const filter = {};
        if (eventId) filter.event = eventId;
        if (action) filter.action = action;
        if (entityType) filter.entityType = entityType;
        if (actorType) filter.actorType = actorType;
        if (from || to) {
            filter.occurredAt = {};
            if (from) filter.occurredAt.$gte = from.date;
            if (to) {
                if (to.exclusive) filter.occurredAt.$lt = to.date;
                else filter.occurredAt.$lte = to.date;
            }
        }

        const catalogue = async (match) => {
            const rows = await AuditLog.aggregate([
                ...(Object.keys(match).length ? [{ $match: match }] : []),
                { $group: { _id: "$action", count: { $sum: 1 } } },
                { $sort: { _id: 1 } }
            ]);
            return rows.map((row) => ({
                action: row._id,
                count: row.count
            }));
        };

        const [total, logs, actions, globalActions] = await Promise.all([
            AuditLog.countDocuments(filter),
            AuditLog.find(filter)
                .sort({ occurredAt: -1, _id: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .lean(),
            catalogue(eventId ? { event: new mongoose.Types.ObjectId(eventId) } : {}),
            catalogue({})
        ]);

        // Resolve event/actor summaries in batch without populate, so a
        // deleted event or user yields null summaries while the raw ids
        // on each row are preserved.
        const eventIds = [
            ...new Set(logs.map((log) => log.event && String(log.event)).filter(Boolean))
        ];
        const actorIds = [
            ...new Set(logs.map((log) => log.actor && String(log.actor)).filter(Boolean))
        ];
        const [events, actors] = await Promise.all([
            eventIds.length
                ? Event.find({ _id: { $in: eventIds } })
                    .select("code title")
                    .lean()
                : [],
            actorIds.length
                ? User.find({ _id: { $in: actorIds } })
                    .select("name role")
                    .lean()
                : []
        ]);
        const eventById = new Map(
            events.map((event) => [
                String(event._id),
                { id: String(event._id), code: event.code, title: event.title }
            ])
        );
        const actorById = new Map(
            actors.map((user) => [
                String(user._id),
                { id: String(user._id), name: user.name, role: user.role }
            ])
        );

        const auditLogs = logs.map((log) =>
            formatAuditLog(log, {
                event: log.event
                    ? eventById.get(String(log.event)) || null
                    : null,
                actor: log.actor
                    ? actorById.get(String(log.actor)) || null
                    : null
            })
        );

        const pagination = paginationMeta({ page, limit, total });

        return res.status(200).json({
            success: true,
            filters: {
                eventId,
                action,
                entityType,
                actorType,
                from: req.query.from ? String(req.query.from) : null,
                to: req.query.to ? String(req.query.to) : null
            },
            auditLogs,
            logs: auditLogs,
            count: auditLogs.length,
            actions,
            actionCatalogue: actions,
            globalActions,
            entityTypes: AUDIT_ENTITY_TYPES,
            actorTypes: AUDIT_ACTOR_TYPES,
            pagination,
            page: pagination.page,
            limit: pagination.limit,
            total: pagination.total,
            totalPages: pagination.totalPages
        });
    } catch (error) {
        return sendReportError(
            res,
            error,
            "Failed to retrieve the audit trail."
        );
    }
};

export default getAuditLogs;
