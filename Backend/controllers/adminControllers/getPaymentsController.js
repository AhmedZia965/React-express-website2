import mongoose from "mongoose";

import Payment from "../../models/Payment.js";
import { formatAdminPayment } from "../../utils/invoiceStatement.js";

const PAYMENT_STATUSES = ["Pending", "Verified", "Rejected", "Voided"];

const escapeRegex = (value) =>
    value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const populatePayment = (query) => query
    .populate("participant", "name email")
    .populate("event", "code title isCancelled cancelledAt organizer")
    .populate(
        "entry",
        "entryType teamName originalTeamName status participant captain originalCaptain"
    )
    .populate(
        "invoice",
        "status originalFee discountPercentage discountAmount amountDue " +
        "amountPaid balanceDue refundEntitlement refundPaid refundDue " +
        "isVoided voidedAt voidReason eventCode eventTitle"
    )
    .populate("reviewedBy", "name email");

// Payment history for admin review context. The pending-only endpoint is
// preserved separately; this additive endpoint also covers verified,
// rejected and voided submissions, with simple status/entry/event/reference
// filters and free-text search. Full financial reports are Section 11.
const getPayments = async (req, res) => {
    try {
        const {
            status,
            q,
            entryId,
            reference,
            eventId,
            invoiceId
        } = req.query;

        const filter = {};

        if (status && status !== "All") {
            if (!PAYMENT_STATUSES.includes(status)) {
                return res.status(400).json({
                    success: false,
                    code: "INVALID_PAYMENT_STATUS",
                    message:
                        "Status must be Pending, Verified, Rejected, Voided or All."
                });
            }
            filter.status = status;
        }

        for (const [value, field, label] of [
            [entryId, "entry", "entry"],
            [eventId, "event", "event"],
            [invoiceId, "invoice", "invoice"]
        ]) {
            if (value) {
                if (!mongoose.Types.ObjectId.isValid(value)) {
                    return res.status(400).json({
                        success: false,
                        code: "INVALID_FILTER_ID",
                        message: `Invalid ${label} ID.`
                    });
                }
                filter[field] = value;
            }
        }

        if (reference) {
            filter.normalizedReference =
                String(reference).trim().toLowerCase();
        }

        const payments = await populatePayment(
            Payment.find(filter).sort({ submittedAt: -1 })
        ).lean();

        let formatted = payments.map(formatAdminPayment);

        if (q && String(q).trim()) {
            const needle = String(q).trim().toLowerCase();
            const pattern = new RegExp(escapeRegex(needle), "i");

            formatted = formatted.filter((payment) => {
                const haystacks = [
                    payment.reference,
                    payment._id?.toString(),
                    payment.entry?._id?.toString(),
                    payment.entry?.teamName,
                    payment.entry?.originalTeamName,
                    payment.event?.code,
                    payment.event?.title,
                    payment.participant?.name,
                    payment.participant?.email,
                    payment.invoice?.eventCode,
                    payment.invoice?.eventTitle
                ];

                return haystacks.some(
                    (value) => value && pattern.test(String(value))
                );
            });
        }

        const requestedLimit = Number(req.query.limit);
        const limit = Number.isSafeInteger(requestedLimit) &&
            requestedLimit > 0
            ? Math.min(requestedLimit, 500)
            : 200;
        const limited = formatted.slice(0, limit);

        return res.status(200).json({
            success: true,
            count: limited.length,
            total: formatted.length,
            payments: limited
        });
    } catch (error) {
        console.error("Get payments error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve payments."
        });
    }
};

export default getPayments;
