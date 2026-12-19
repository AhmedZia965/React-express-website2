
import mongoose from "mongoose";

import Invoice from "../../models/Invoice.js";
import Payment from "../../models/Payment.js";
import Refund from "../../models/Refund.js";
import Festival from "../../models/Festival.js";
import Notification from "../../models/Notification.js";
import AuditLog from "../../models/AuditLog.js";

const recordRefund = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { invoiceId } = req.params;
        const { amount, transactionId, paymentId } = req.body;

        if (!mongoose.Types.ObjectId.isValid(invoiceId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid invoice ID."
            });
        }

        const refundAmount = Number(amount);

        if (
            !Number.isSafeInteger(refundAmount) ||
            refundAmount <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Refund amount must be a positive whole number."
            });
        }

        if (typeof transactionId !== "string") {
            return res.status(400).json({
                success: false,
                message: "Refund transaction ID is required."
            });
        }

        const trimmedTransactionId = transactionId.trim();

        if (
            trimmedTransactionId.length === 0 ||
            trimmedTransactionId.length > 100
        ) {
            return res.status(400).json({
                success: false,
                message: "Transaction ID must contain 1 to 100 characters."
            });
        }

        const normalizedTransactionId =
            trimmedTransactionId.toLowerCase();

        if (
            paymentId !== undefined &&
            !mongoose.Types.ObjectId.isValid(paymentId)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid payment ID."
            });
        }

        let responseData;

        await session.withTransaction(async () => {
            // Serialize financial changes using the festival lock.
            const festivalLock = await Festival.updateOne(
                { _id: "UNIVERSITY_TECH_FESTIVAL" },
                { $inc: { registrationVersion: 1 } },
                { session }
            );

            if (festivalLock.matchedCount !== 1) {
                throw new Error("Festival has not been configured.");
            }

            const festival = await Festival.findById(
                "UNIVERSITY_TECH_FESTIVAL"
            ).session(session);

            if (!festival || !festival.festivalClock) {
                throw new Error("Festival clock is unavailable.");
            }

            const currentTime = new Date(festival.festivalClock);

            if (Number.isNaN(currentTime.getTime())) {
                throw new Error("Festival clock is invalid.");
            }

            const invoice = await Invoice.findById(
                invoiceId
            ).session(session);

            if (!invoice) {
                throw new Error("Invoice not found.");
            }

            if (!invoice.isVoided) {
                throw new Error(
                    "A refund can only be recorded for a voided invoice."
                );
            }

            if (
                !invoice.paymentAuthorizedUser ||
                invoice.refundEntitlement <= 0
            ) {
                throw new Error(
                    "This invoice has no refundable entitlement."
                );
            }

            if (refundAmount > invoice.refundDue) {
                throw new Error(
                    `Refund exceeds the outstanding refundable amount of PKR ${invoice.refundDue}.`
                );
            }

            // Prevent reuse of a refund transaction ID.
            const existingRefund = await Refund.findOne({
                normalizedTransactionId
            }).session(session);

            if (existingRefund) {
                throw new Error(
                    "This refund transaction ID has already been recorded."
                );
            }

            let payment = null;

            if (paymentId) {
                payment = await Payment.findOne({
                    _id: paymentId,
                    invoice: invoice._id,
                    status: "Verified"
                }).session(session);

                if (!payment) {
                    throw new Error(
                        "The selected verified payment does not belong to this invoice."
                    );
                }
            }

            const previousInvoice = {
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

            invoice.refundPaid += refundAmount;
            invoice.refundDue -= refundAmount;

            await invoice.save({ session });

            const notifications = invoice.participants.map(recipient => ({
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
                await Notification.create(notifications, { session, ordered: true });
            }

            await AuditLog.create(
                [{
                    actorType: "User",
                    actor: req.user._id,
                    action: "RefundRecorded",
                    entityType: "Refund",
                    entity: refund._id,
                    event: invoice.event,
                    occurredAt: currentTime,
                    before: previousInvoice,
                    after: {
                        refundId: refund._id,
                        amount: refund.amount,
                        refundPaid: invoice.refundPaid,
                        refundDue: invoice.refundDue,
                        transactionId: refund.transactionId
                    }
                }],
                { session }
            );

            responseData = {
                refundId: refund._id,
                invoiceId: invoice._id,
                participant: refund.participant,
                amount: refund.amount,
                transactionId: refund.transactionId,
                refundPaid: invoice.refundPaid,
                refundDue: invoice.refundDue,
                recordedAt: refund.recordedAt
            };
        });

        return res.status(201).json({
            success: true,
            message: "Refund recorded successfully.",
            refund: responseData
        });

    } catch (error) {
        console.error("Record refund error:", error);

        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "This refund transaction ID has already been used."
            });
        }

        return res.status(400).json({
            success: false,
            message: error.message || "Failed to record refund."
        });

    } finally {
        await session.endSession();
    }
};

export default recordRefund;
