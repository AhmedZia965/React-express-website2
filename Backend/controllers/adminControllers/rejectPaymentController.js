import mongoose from "mongoose";

import Payment from "../../models/Payment.js";
import Invoice from "../../models/Invoice.js";
import Festival from "../../models/Festival.js";
import Notification from "../../models/Notification.js";

const rejectPayment = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { paymentId } = req.params;
        const { reason } = req.body;

        if (!mongoose.Types.ObjectId.isValid(paymentId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid payment ID."
            });
        }

        if (typeof reason !== "string" || !reason.trim()) {
            return res.status(400).json({
                success: false,
                message: "A rejection reason is required."
            });
        }

        const rejectionReason = reason.trim();

        if (rejectionReason.length > 500) {
            return res.status(400).json({
                success: false,
                message: "Rejection reason cannot exceed 500 characters."
            });
        }

        let responseData;

        await session.withTransaction(async () => {

            // Lock financial operations against simultaneous changes.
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

            if (!festival) {
                throw new Error("Festival has not been configured.");
            }

            const currentTime = festival.festivalClock;

            if (
                !currentTime ||
                Number.isNaN(new Date(currentTime).getTime())
            ) {
                throw new Error("Festival clock is unavailable.");
            }

            const payment = await Payment.findById(
                paymentId
            ).session(session);

            if (!payment) {
                throw new Error("Payment not found.");
            }

            if (payment.status !== "Pending") {
                throw new Error(
                    "This payment has already been reviewed."
                );
            }

            const invoice = await Invoice.findById(
                payment.invoice
            ).session(session);

            if (!invoice) {
                throw new Error("Invoice not found.");
            }

            // Rejection does not change the invoice balance.
            payment.status = "Rejected";
            payment.reviewedAt = currentTime;
            payment.reviewedBy = req.user._id;
            payment.rejectionReason = rejectionReason;

            await payment.save({ session });

            // Notify everyone entitled to access this invoice.
            const notifications = invoice.participants.map(recipient => ({
                recipient,
                actor: req.user._id,
                event: invoice.event,
                entry: invoice.entry,
                eventCode: invoice.eventCode,
                teamName: invoice.teamName,
                action: "PaymentRejected",
                title: "Payment rejected",
                message:
                    `Your payment of PKR ${payment.amount} for ${invoice.eventTitle} was rejected. Reason: ${rejectionReason}`,
                details: {
                    paymentId: payment._id,
                    invoiceId: invoice._id,
                    amount: payment.amount,
                    reference: payment.reference,
                    rejectionReason,
                    balanceDue: invoice.balanceDue
                },
                occurredAt: currentTime,
                notificationKey:
                    `${payment._id}:PaymentRejected:${recipient}`
            }));

            if (notifications.length > 0) {
                await Notification.create(notifications, { session, ordered: true });
            }

            responseData = {
                paymentId: payment._id,
                invoiceId: invoice._id,
                paymentStatus: payment.status,
                amount: payment.amount,
                reference: payment.reference,
                rejectionReason: payment.rejectionReason,
                reviewedAt: payment.reviewedAt,
                balanceDue: invoice.balanceDue
            };
        });

        return res.status(200).json({
            success: true,
            message: "Payment rejected successfully.",
            payment: responseData
        });

    } catch (error) {
        console.error("Reject payment error:", error);

        return res.status(400).json({
            success: false,
            message: error.message || "Failed to reject payment."
        });

    } finally {
        await session.endSession();
    }
};

export default rejectPayment;