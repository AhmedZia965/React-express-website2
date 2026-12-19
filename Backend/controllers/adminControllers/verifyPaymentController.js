import mongoose from "mongoose";

import Payment from "../../models/Payment.js";
import Invoice from "../../models/Invoice.js";
import Festival from "../../models/Festival.js";
import Notification from "../../models/Notification.js";

const verifyPayment = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { paymentId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(paymentId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid payment ID."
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

            // Validate the payment amount and outstanding balance.
            if (
                !Number.isSafeInteger(payment.amount) ||
                payment.amount <= 0 ||
                !Number.isSafeInteger(invoice.balanceDue) ||
                invoice.balanceDue < 0 ||
                payment.amount > invoice.balanceDue
            ) {
                throw new Error(
                    "Payment amount must be a positive whole number and cannot exceed the outstanding invoice balance."
                );
            }

            // Update the invoice's financial balance.
            invoice.amountPaid += payment.amount;
            invoice.balanceDue = invoice.amountDue - invoice.amountPaid;

            if (invoice.balanceDue < 0) {
                throw new Error("Invoice balance cannot become negative.");
            }

            invoice.status =
                invoice.balanceDue === 0
                    ? "Paid"
                    : "PartiallyPaid";

            await invoice.save({ session });

            // Mark the payment as verified.
            payment.status = "Verified";
            payment.reviewedAt = currentTime;
            payment.reviewedBy = req.user._id;
            payment.rejectionReason = null;

            await payment.save({ session });

            // Notify everyone entitled to access this invoice.
            const notifications = invoice.participants.map(recipient => ({
                recipient,
                actor: req.user._id,
                event: invoice.event,
                entry: invoice.entry,
                eventCode: invoice.eventCode,
                teamName: invoice.teamName,
                action: "PaymentVerified",
                title: "Payment verified",
                message:
                    `Your payment of PKR ${payment.amount} for ${invoice.eventTitle} has been verified. Outstanding balance: PKR ${invoice.balanceDue}.`,
                details: {
                    paymentId: payment._id,
                    invoiceId: invoice._id,
                    amount: payment.amount,
                    amountPaid: invoice.amountPaid,
                    balanceDue: invoice.balanceDue,
                    invoiceStatus: invoice.status
                },
                occurredAt: currentTime,
                notificationKey:
                    `${payment._id}:PaymentVerified:${recipient}`
            }));

            if (notifications.length > 0) {
                await Notification.create(notifications, { session, ordered: true });
            }

            responseData = {
                paymentId: payment._id,
                invoiceId: invoice._id,
                paymentStatus: payment.status,
                verifiedAmount: payment.amount,
                amountPaid: invoice.amountPaid,
                balanceDue: invoice.balanceDue,
                invoiceStatus: invoice.status,
                reviewedAt: payment.reviewedAt
            };
        });

        return res.status(200).json({
            success: true,
            message: "Payment verified successfully.",
            payment: responseData
        });

    } catch (error) {
        console.error("Verify payment error:", error);

        return res.status(400).json({
            success: false,
            message: error.message || "Failed to verify payment."
        });

    } finally {
        await session.endSession();
    }
};

export default verifyPayment;