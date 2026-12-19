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

const verifyPayment = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { paymentId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(paymentId)) {
            throw createPaymentError(
                "Invalid payment ID.",
                400,
                "INVALID_PAYMENT_ID"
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

            // Repeating a completed verification returns the recorded
            // outcome without repeating financial, audit or notification
            // effects.
            if (payment.status === "Verified") {
                idempotentReplay = true;
                responseData = paymentSummary(payment, invoice, {
                    verifiedAmount: payment.amount,
                    idempotentReplay: true
                });
                return;
            }

            if (payment.status === "Voided") {
                throw createPaymentError(
                    "This payment has been voided and cannot be verified.",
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
                    "This invoice has been voided and its payments cannot be verified.",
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

            // A submission is for the entire outstanding balance, so
            // verification must match that balance exactly; there is no
            // partial-payment path.
            if (!Number.isSafeInteger(payment.amount) ||
                payment.amount <= 0 ||
                !Number.isSafeInteger(invoice.balanceDue) ||
                payment.amount !== invoice.balanceDue ||
                !Number.isSafeInteger(invoice.amountPaid) ||
                invoice.amountPaid + payment.amount !== invoice.amountDue) {
                throw createPaymentError(
                    "Payment amount must equal the entire outstanding invoice balance.",
                    409,
                    "PAYMENT_AMOUNT_MISMATCH",
                    {
                        payment: paymentSummary(payment, invoice),
                        balanceDue: invoice.balanceDue
                    }
                );
            }

            const before = {
                paymentStatus: payment.status,
                invoiceStatus: invoice.status,
                amountPaid: invoice.amountPaid,
                balanceDue: invoice.balanceDue,
                reviewedAt: payment.reviewedAt,
                reviewedBy: payment.reviewedBy
            };

            invoice.amountPaid += payment.amount;
            invoice.balanceDue = invoice.amountDue - invoice.amountPaid;
            invoice.status = "Paid";
            await invoice.save({ session });

            payment.status = "Verified";
            payment.reviewedAt = currentTime;
            payment.reviewedBy = req.user._id;
            payment.rejectionReason = null;
            await payment.save({ session });

            await auditPaymentOperation({
                actor: req.user._id,
                action: "PaymentVerified",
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
                    reviewedBy: payment.reviewedBy
                },
                session
            });

            const notifications = invoice.participants.map((recipient) => ({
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
                await Notification.create(
                    notifications,
                    { session, ordered: true }
                );
            }

            responseData = paymentSummary(payment, invoice, {
                verifiedAmount: payment.amount
            });
        });

        return res.status(200).json({
            success: true,
            message: idempotentReplay
                ? "This payment was already verified."
                : "Payment verified successfully.",
            idempotentReplay,
            payment: responseData
        });
    } catch (error) {
        if (!error.statusCode) {
            console.error("Verify payment error:", error);
        }
        return sendPaymentError(res, error, "Failed to verify payment.");
    } finally {
        await session.endSession();
    }
};

export default verifyPayment;
