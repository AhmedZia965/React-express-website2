import mongoose from "mongoose";

import Invoice from "../../models/Invoice.js";
import Payment from "../../models/Payment.js";
import Refund from "../../models/Refund.js";
import Festival from "../../models/Festival.js";
import Notification from "../../models/Notification.js";
import AuditLog from "../../models/AuditLog.js";

const createError = (message, statusCode = 400, code) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    error.code = code;
    return error;
};

const refundSummary = (refund, invoice, extra = {}) => ({
    refundId: refund._id,
    invoiceId: refund.invoice,
    entryId: refund.entry,
    eventId: refund.event,
    paymentId: refund.payment || null,
    participant: refund.participant,
    amount: refund.amount,
    transactionId: refund.transactionId,
    reason: refund.reason,
    refundEntitlement: invoice?.refundEntitlement,
    refundPaid: invoice?.refundPaid,
    refundDue: invoice?.refundDue,
    recordedAt: refund.recordedAt,
    ...extra
});

// Record one refund installment. Transaction IDs are unique across the
// festival and cannot collide with a payment reference (a different
// operation). An identical retry returns the recorded installment
// without repeating financial, audit or notification effects.
const recordRefund = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { invoiceId } = req.params;
        const { amount, transactionId, paymentId } = req.body || {};

        if (!mongoose.Types.ObjectId.isValid(invoiceId)) {
            throw createError(
                "Invalid invoice ID.", 400, "INVALID_INVOICE_ID");
        }

        const refundAmount = Number(amount);

        if (typeof amount === "boolean" || amount === null ||
            amount === undefined || Array.isArray(amount) ||
            !Number.isSafeInteger(refundAmount) || refundAmount <= 0) {
            throw createError(
                "Refund amount must be a positive whole number.",
                400, "INVALID_REFUND_AMOUNT");
        }

        if (typeof transactionId !== "string") {
            throw createError(
                "Refund transaction ID is required.",
                400, "TRANSACTION_ID_REQUIRED");
        }

        const trimmedTransactionId = transactionId.trim();

        if (trimmedTransactionId.length === 0 ||
            trimmedTransactionId.length > 100) {
            throw createError(
                "Transaction ID must contain 1 to 100 characters.",
                400, "INVALID_TRANSACTION_ID");
        }

        const normalizedTransactionId =
            trimmedTransactionId.toLowerCase();

        if (paymentId !== undefined && paymentId !== null &&
            paymentId !== "" &&
            !mongoose.Types.ObjectId.isValid(paymentId)) {
            throw createError(
                "Invalid payment ID.", 400, "INVALID_PAYMENT_ID");
        }

        let responseData;
        let idempotentReplay = false;

        await session.withTransaction(async () => {
            // Serialize financial changes using the festival lock, so
            // simultaneous installments cannot exceed the entitlement.
            const festivalLock = await Festival.updateOne(
                { _id: "UNIVERSITY_TECH_FESTIVAL" },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (festivalLock.matchedCount !== 1) {
                throw createError(
                    "Festival has not been configured.",
                    404, "FESTIVAL_NOT_CONFIGURED");
            }

            const festival = await Festival.findById(
                "UNIVERSITY_TECH_FESTIVAL"
            ).session(session);

            if (!festival || !festival.festivalClock ||
                Number.isNaN(new Date(festival.festivalClock).getTime())) {
                throw createError(
                    "Festival clock is unavailable.",
                    409, "FESTIVAL_CLOCK_UNAVAILABLE");
            }

            const currentTime = new Date(festival.festivalClock);

            const invoice = await Invoice.findById(
                invoiceId
            ).session(session);

            if (!invoice) {
                throw createError(
                    "Invoice not found.", 404, "INVOICE_NOT_FOUND");
            }

            // Recompute paid/due from the installment records; stored
            // totals are a cache, never the source of truth.
            const refundRecords = await Refund.find({
                invoice: invoice._id
            }).session(session);
            const recordedRefundPaid = refundRecords.reduce(
                (total, refund) => total + refund.amount, 0);
            const reconciledDue = Math.max(
                0,
                (invoice.refundEntitlement || 0) - recordedRefundPaid
            );

            // Identical retry / transaction-ID reuse, checked before
            // the cap so a retry after full settlement still returns
            // the one recorded outcome.
            const existingRefund = await Refund.findOne({
                normalizedTransactionId
            }).session(session);

            if (existingRefund) {
                const samePayment =
                    (!paymentId && !existingRefund.payment) ||
                    (paymentId && existingRefund.payment &&
                        existingRefund.payment.toString() ===
                            String(paymentId));
                const identical =
                    existingRefund.invoice.toString() ===
                        invoice._id.toString() &&
                    existingRefund.amount === refundAmount &&
                    samePayment;
                if (!identical) {
                    throw createError(
                        "This transaction ID has already been used for a different operation.",
                        409, "TRANSACTION_ID_REUSED");
                }
                if (invoice.refundPaid !== recordedRefundPaid ||
                    invoice.refundDue !== reconciledDue) {
                    invoice.refundPaid = recordedRefundPaid;
                    invoice.refundDue = reconciledDue;
                    await invoice.save({ session });
                }
                idempotentReplay = true;
                responseData = refundSummary(existingRefund, invoice, {
                    idempotentReplay: true
                });
                return;
            }

            // A payment reference is a different operation: its ID
            // cannot be reused as a refund transaction ID.
            const paymentWithReference = await Payment.findOne({
                normalizedReference: normalizedTransactionId
            }).session(session);
            if (paymentWithReference) {
                throw createError(
                    "This transaction ID has already been used for a different operation.",
                    409, "TRANSACTION_ID_REUSED");
            }

            if (!invoice.isVoided && invoice.status !== "Voided") {
                throw createError(
                    "A refund can only be recorded for a voided invoice.",
                    409, "INVOICE_NOT_VOIDED");
            }

            if (!invoice.paymentAuthorizedUser ||
                invoice.refundEntitlement <= 0) {
                throw createError(
                    "This invoice has no refundable entitlement.",
                    409, "NO_REFUND_ENTITLEMENT");
            }

            if (refundAmount > reconciledDue) {
                throw createError(
                    `Refund exceeds the outstanding refundable amount of PKR ${reconciledDue}.`,
                    409, "REFUND_EXCEEDS_DUE");
            }

            let payment = null;

            if (paymentId) {
                payment = await Payment.findOne({
                    _id: paymentId,
                    invoice: invoice._id,
                    status: "Verified"
                }).session(session);

                if (!payment) {
                    throw createError(
                        "The selected verified payment does not belong to this invoice.",
                        409, "PAYMENT_NOT_VERIFIED_FOR_INVOICE");
                }

                // Installments allocated to one payment cannot exceed
                // that payment's verified amount.
                const allocatedToPayment = refundRecords
                    .filter((refund) => refund.payment &&
                        refund.payment.toString() ===
                            payment._id.toString())
                    .reduce((total, refund) => total + refund.amount, 0);
                if (allocatedToPayment + refundAmount > payment.amount) {
                    throw createError(
                        "Refund installments allocated to this payment exceed its verified amount.",
                        409, "REFUND_EXCEEDS_PAYMENT");
                }
            }

            const previousInvoice = {
                refundEntitlement: invoice.refundEntitlement,
                refundPaid: invoice.refundPaid,
                refundDue: invoice.refundDue
            };

            const [refund] = await Refund.create(
                [{
                    event: invoice.event,
                    invoice: invoice._id,
                    entry: invoice.entry,
                    payment: payment ? payment._id : null,
                    participant: invoice.paymentAuthorizedUser,
                    amount: refundAmount,
                    transactionId: trimmedTransactionId,
                    normalizedTransactionId,
                    reason: invoice.voidReason,
                    recordedBy: req.user._id,
                    recordedAt: currentTime
                }],
                { session }
            );

            invoice.refundPaid = recordedRefundPaid + refundAmount;
            invoice.refundDue = reconciledDue - refundAmount;

            await invoice.save({ session });

            const notifications = invoice.participants.map((recipient) => ({
                recipient,
                actor: req.user._id,
                event: invoice.event,
                entry: invoice.entry,
                eventCode: invoice.eventCode,
                teamName: invoice.teamName,
                action: "RefundRecorded",
                title: "Refund recorded",
                message:
                    `A refund of PKR ${refundAmount} has been recorded for ${invoice.eventTitle}. Remaining refund: PKR ${invoice.refundDue}.`,
                details: {
                    refundId: refund._id,
                    invoiceId: invoice._id,
                    amount: refundAmount,
                    transactionId: trimmedTransactionId,
                    refundPaid: invoice.refundPaid,
                    refundDue: invoice.refundDue
                },
                occurredAt: currentTime,
                notificationKey:
                    `${refund._id}:RefundRecorded:${recipient}`
            }));

            if (notifications.length > 0) {
                await Notification.create(notifications, {
                    session,
                    ordered: true
                });
            }

            await AuditLog.create(
                [{
                    actorType: "User",
                    actor: req.user._id,
                    actorLabel: "Admin",
                    action: "RefundRecorded",
                    entityType: "Refund",
                    entity: refund._id,
                    event: invoice.event,
                    occurredAt: currentTime,
                    before: previousInvoice,
                    after: {
                        refundId: refund._id,
                        amount: refund.amount,
                        refundEntitlement: invoice.refundEntitlement,
                        refundPaid: invoice.refundPaid,
                        refundDue: invoice.refundDue,
                        transactionId: refund.transactionId
                    },
                    details: {
                        invoiceId: invoice._id,
                        entryId: invoice.entry,
                        paymentId: refund.payment
                    }
                }],
                { session }
            );

            responseData = refundSummary(refund, invoice);
        });

        return res.status(idempotentReplay ? 200 : 201).json({
            success: true,
            message: idempotentReplay
                ? "This refund installment was already recorded."
                : "Refund recorded successfully.",
            idempotentReplay,
            refund: responseData
        });

    } catch (error) {
        if (error.code === 11000) {
            // Unique-index race: reconcile against the recorded refund.
            try {
                const normalizedTransactionId =
                    String(req.body?.transactionId || "")
                        .trim().toLowerCase();
                const recorded = await Refund.findOne({
                    normalizedTransactionId
                });
                if (recorded &&
                    recorded.invoice.toString() === req.params.invoiceId &&
                    recorded.amount === Number(req.body?.amount)) {
                    const invoice = await Invoice.findById(recorded.invoice);
                    return res.status(200).json({
                        success: true,
                        message:
                            "This refund installment was already recorded.",
                        idempotentReplay: true,
                        refund: refundSummary(recorded, invoice, {
                            idempotentReplay: true
                        })
                    });
                }
                if (recorded) {
                    return res.status(409).json({
                        success: false,
                        code: "TRANSACTION_ID_REUSED",
                        message:
                            "This transaction ID has already been used for a different operation."
                    });
                }
            } catch (reconcileError) {
                console.error(
                    "Record refund reconciliation error:", reconcileError);
            }
        }

        if (!error.statusCode) {
            console.error("Record refund error:", error);
        }

        return res.status(error.statusCode || 500).json({
            success: false,
            code: error.code || undefined,
            message: error.statusCode
                ? error.message
                : "Failed to record refund."
        });

    } finally {
        await session.endSession();
    }
};

export default recordRefund;
