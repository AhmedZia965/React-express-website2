import mongoose from "mongoose";

import Appeal from "../../models/Appeal.js";
import { idString } from "../../utils/evaluations.js";
import {
    appealDto,
    createAppealError,
    loadCurrentResultsByEvent,
    sendAppealError
} from "../../utils/appeals.js";

const STATUSES = ["Pending", "Accepted", "Rejected"];

// Admin appeal workspace: every appeal, optionally filtered by event
// (id or code), status and a free-text query over team, event,
// appellant and criterion. Each row carries the current published
// version, the disputed average and rank from the current ranking,
// and any ruling recorded so far.
const getAppeals = async (req, res) => {
    try {
        const filter = {};

        const eventParam = req.query.event ?? req.query.eventId;
        if (eventParam) {
            if (mongoose.Types.ObjectId.isValid(String(eventParam))) {
                filter.event = eventParam;
            } else {
                filter.eventCode = String(eventParam).trim().toUpperCase();
            }
        }

        if (req.query.status) {
            const status = STATUSES.find(
                (candidate) =>
                    candidate.toLowerCase() ===
                    String(req.query.status).trim().toLowerCase()
            );
            if (!status) {
                throw createAppealError(
                    "Status must be Pending, Accepted or Rejected.",
                    400,
                    "INVALID_STATUS"
                );
            }
            filter.status = status;
        }

        const appeals = await Appeal.find(filter)
            .populate("appellant", "name email")
            .sort({ submittedAt: -1 });

        const currentByEvent = await loadCurrentResultsByEvent(
            appeals.map((appeal) => appeal.event)
        );

        let formatted = appeals.map((appeal) =>
            appealDto(appeal, {
                appellant: appeal.appellant,
                current: currentByEvent.get(idString(appeal.event)) || null,
                admin: true
            })
        );

        const query = String(req.query.q || "").trim().toLowerCase();
        if (query) {
            formatted = formatted.filter((appeal) =>
                [
                    appeal.id,
                    appeal.teamName,
                    appeal.eventCode,
                    appeal.eventTitle,
                    appeal.criterion,
                    appeal.grounds,
                    appeal.status,
                    appeal.appellant?.name,
                    appeal.appellant?.email
                ].some(
                    (value) =>
                        value &&
                        String(value).toLowerCase().includes(query)
                )
            );
        }

        return res.status(200).json({
            success: true,
            count: formatted.length,
            appeals: formatted
        });
    } catch (error) {
        return sendAppealError(res, error, "Failed to retrieve appeals.");
    }
};

export default getAppeals;
