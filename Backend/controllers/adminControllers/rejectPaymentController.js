import mongoose from "mongoose";

import Payment from "../../models/Payment.js";
import Invoice from "../../models/Invoice.js";
import Notification from "../../models/Notification.js";
import {
    assertInvoicePayable,
    auditPaymentOperation,
    createPaymentError,
    lockFestivalForPayment,
    paymentSummary,
    sendPaymentError
} from "../../utils/paymentOperations.js";

const rejectPayment = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { paymentId } = req.params;
        const { reason } = req.body || {};

        if (!mongoose.Types.ObjectId.isValid(paymentId)) {
            throw createPaymentError(
                "Invalid payment ID.",
                400,
                "INVALID_PAYMENT_ID"
            );
        }

        if (typeof reason !== "string" || !reason.trim()) {
            throw createPaymentError(
                "A rejection reason is required.",
                400,
                "REJECTION_REASON_REQUIRED"
            );
        }

        const rejectionReason = reason.trim();

        if (rejectionReason.length > 500) {
            throw createPaymentError(
                "Rejection reason cannot exceed 500 characters.",
                400,
                "REJECTION_REASON_TOO_LONG"
            );
        }

        let responseData;
        let idempotentReplay = false;

        await session.withTransaction(async () => {
            const { currentTime } = await lockFestivalForPayment(session);

            const payment = await Payment.findById(paymentId).session(session);

            if (!payment) {
                throw createPaymentError(
                    "Payment not found.",
                    404,
                    "PAYMENT_NOT_FOUND"
                );
            }

            const invoice = await Invoice.findById(
                payment.invoice
            ).session(session);

            if (!invoice) {
                throw createPaymentError(
                    "Invoice not found.",
                    404,
                    "INVOICE_NOT_FOUND"
                );
            }

            // Repeating the identical rejection returns the recorded
            // outcome; a different reason cannot rewrite history.
            if (payment.status === "Rejected") {
                if (payment.rejectionReason === rejectionReason) {
                    idempotentReplay = true;
                    responseData = paymentSummary(payment, invoice, {
                        idempotentReplay: true
                    });
                    return;
                }

                throw createPaymentError(
                    "This payment has already been reviewed.",
                    409,
                    "PAYMENT_ALREADY_REVIEWED",
                    { payment: paymentSummary(payment, invoice) }
                );
            }

            if (payment.status === "Voided") {
                throw createPaymentError(
                    "This payment has been voided and cannot be rejected.",
                    409,
                    "PAYMENT_VOIDED",
                    { payment: paymentSummary(payment, invoice) }
                );
            }

            if (payment.status !== "Pending") {
                throw createPaymentError(
                    "This payment has already been reviewed.",
                    409,
                    "PAYMENT_ALREADY_REVIEWED",
                    { payment: paymentSummary(payment, invoice) }
                );
            }

            if (invoice.isVoided || invoice.status === "Voided") {
                throw createPaymentError(
                    "This invoice has been voided and its payments cannot be reviewed.",
                    409,
                    "INVOICE_VOIDED",
                    { payment: paymentSummary(payment, invoice) }
                );
            }

            await assertInvoicePayable({ invoice, payment, session });

            if (invoice.status === "Paid" || invoice.balanceDue <= 0) {
                throw createPaymentError(
                    "This invoice has already been settled.",
                    409,
                    "INVOICE_SETTLED",
                    { payment: paymentSummary(payment, invoice) }
                );
            }

            const before = {
                paymentStatus: payment.status,
                invoiceStatus: invoice.status,
                amountPaid: invoice.amountPaid,
                balanceDue: invoice.balanceDue,
                reviewedAt: payment.reviewedAt,
                reviewedBy: payment.reviewedBy,
                rejectionReason: payment.rejectionReason
            };

            // Rejection does not change the invoice balance, and the
            // reference stays reserved: a replacement submission needs a
            // fresh reference.
            payment.status = "Rejected";
            payment.reviewedAt = currentTime;
            payment.reviewedBy = req.user._id;
            payment.rejectionReason = rejectionReason;
            await payment.save({ session });

            await auditPaymentOperation({
                actor: req.user._id,
                action: "PaymentRejected",
                payment,
                invoice,
                occurredAt: currentTime,
                before,
                after: {
                    paymentStatus: payment.status,
                    invoiceStatus: invoice.status,
                    amountPaid: invoice.amountPaid,
                    balanceDue: invoice.balanceDue,
                    reviewedAt: payment.reviewedAt,
                    reviewedBy: payment.reviewedBy,
                    rejectionReason: payment.rejectionReason
                },
                details: { rejectionReason },
                session
            });

            const notifications = invoice.participants.map((recipient) => ({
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
                await Notification.create(
                    notifications,
                    { session, ordered: true }
                );
            }

            responseData = paymentSummary(payment, invoice);
        });

        return res.status(200).json({
            success: true,
            message: idempotentReplay
                ? "This payment was already rejected."
                : "Payment rejected successfully.",
            idempotentReplay,
            payment: responseData
        });
    } catch (error) {
        if (!error.statusCode) {
            console.error("Reject payment error:", error);
        }
        return sendPaymentError(res, error, "Failed to reject payment.");
    } finally {
        await session.endSession();
    }
};

export default rejectPayment;
