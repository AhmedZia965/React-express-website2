import mongoose from "mongoose";

import Invoice from "../../models/Invoice.js";
import Payment from "../../models/Payment.js";
import Festival from "../../models/Festival.js";
import Notification from "../../models/Notification.js";

const submitPayment = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { invoiceId } = req.params;
        const { amount, reference } = req.body;

        if (!mongoose.Types.ObjectId.isValid(invoiceId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid invoice ID."
            });
        }

        // Validate payment amount.
        const paymentAmount = Number(amount);

        if (
            !Number.isSafeInteger(paymentAmount) ||
            paymentAmount <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Payment amount must be a positive whole number."
            });
        }

        // Validate and normalize the payment reference.
        if (typeof reference !== "string") {
            return res.status(400).json({
                success: false,
                message: "Payment reference is required."
            });
        }

        const trimmedReference = reference.trim();

        if (
            trimmedReference.length === 0 ||
            trimmedReference.length > 100
        ) {
            return res.status(400).json({
                success: false,
                message: "Payment reference must contain 1 to 100 characters."
            });
        }

        const normalizedReference = trimmedReference.toLowerCase();

        let responseData;

        await session.withTransaction(async () => {

            // Lock the festival against simultaneous payment submissions.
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

            const invoice = await Invoice.findById(
                invoiceId
            ).session(session);

            if (!invoice) {
                throw new Error("Invoice not found.");
            }

            // Only the participant or original team captain may pay.
            if (
                !invoice.paymentAuthorizedUser ||
                invoice.paymentAuthorizedUser.toString() !==
                req.user._id.toString()
            ) {
                throw new Error(
                    "You are not authorized to submit payment for this invoice."
                );
            }

            if (
                invoice.status === "Paid" ||
                invoice.balanceDue <= 0
            ) {
                throw new Error("This invoice has already been paid.");
            }

                      if (paymentAmount !== invoice.balanceDue) {
                throw new Error(
                    `Payment must be for the entire outstanding balance of PKR ${invoice.balanceDue}.`
                );
            }

            // Prevent multiple pending payments for the same invoice.
            const existingPendingPayment = await Payment.findOne({
                invoice: invoice._id,
                status: "Pending"
            }).session(session);

            if (existingPendingPayment) {
                throw new Error(
                    "A payment for this invoice is already awaiting review."
                );
            }

            // Create the payment submission.
            const [payment] = await Payment.create(
                [{
                    invoice: invoice._id,
                    entry: invoice.entry,
                    event: invoice.event,
                    participant: req.user._id,
                    amount: paymentAmount,
                    reference: trimmedReference,
                    normalizedReference,
                    status: "Pending",
                    submittedAt: currentTime
                }],
                { session }
            );

            // Notify everyone entitled to access this invoice.
            const notifications = invoice.participants.map(recipient => ({
                recipient,
                actor: req.user._id,
                event: invoice.event,
                entry: invoice.entry,
                eventCode: invoice.eventCode,
                teamName: invoice.teamName,
                action: "PaymentSubmitted",
                title: "Payment submitted",
                message:
                    `A payment of PKR ${paymentAmount} has been submitted for ${invoice.eventTitle} and is awaiting admin review.`,
                details: {
                    paymentId: payment._id,
                    invoiceId: invoice._id,
                    amount: paymentAmount,
                    reference: trimmedReference
                },
                occurredAt: currentTime,
                notificationKey:
                    `${payment._id}:PaymentSubmitted:${recipient}`
            }));

            if (notifications.length > 0) {
                await Notification.create(notifications, { session, ordered: true });
            }

            responseData = {
                paymentId: payment._id,
                invoiceId: invoice._id,
                amount: payment.amount,
                reference: payment.reference,
                status: payment.status,
                submittedAt: payment.submittedAt
            };
        });

        return res.status(201).json({
            success: true,
            message: "Payment submitted successfully. It is awaiting admin review.",
            payment: responseData
        });

    } catch (error) {
        console.error("Submit payment error:", error);

        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "This payment reference has already been used, or a payment is already pending."
            });
        }

        return res.status(400).json({
            success: false,
            message: error.message || "Failed to submit payment."
        });

    } finally {
        await session.endSession();
    }
};

export default submitPayment;