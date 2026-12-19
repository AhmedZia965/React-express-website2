import mongoose from "mongoose";

import Invoice from "../../models/Invoice.js";
import Payment from "../../models/Payment.js";
import Notification from "../../models/Notification.js";
import Refund from "../../models/Refund.js";
import {
    assertInvoicePayable,
    auditPaymentOperation,
    createPaymentError,
    lockFestivalForPayment,
    paymentSummary,
    sendPaymentError
} from "../../utils/paymentOperations.js";

const isIdenticalSubmission = (payment, invoice, userId, amount) =>
    payment &&
    payment.invoice.toString() === invoice._id.toString() &&
    payment.entry.toString() === invoice.entry.toString() &&
    payment.participant.toString() === userId.toString() &&
    payment.amount === amount;

const submitPayment = async (req, res) => {
    const session = await mongoose.startSession();

    try {
        const { invoiceId } = req.params;
        const { amount, reference } = req.body || {};

        if (!mongoose.Types.ObjectId.isValid(invoiceId)) {
            throw createPaymentError(
                "Invalid invoice ID.",
                400,
                "INVALID_INVOICE_ID"
            );
        }

        if (typeof amount === "boolean" ||
            amount === null ||
            amount === undefined ||
            Array.isArray(amount)) {
            throw createPaymentError(
                "Payment amount must be a positive whole number.",
                400,
                "INVALID_PAYMENT_AMOUNT"
            );
        }

        const paymentAmount = Number(amount);

        if (!Number.isSafeInteger(paymentAmount) || paymentAmount <= 0) {
            throw createPaymentError(
                "Payment amount must be a positive whole number.",
                400,
                "INVALID_PAYMENT_AMOUNT"
            );
        }

        if (typeof reference !== "string") {
            throw createPaymentError(
                "Payment reference is required.",
                400,
                "PAYMENT_REFERENCE_REQUIRED"
            );
        }

        const trimmedReference = reference.trim();

        if (trimmedReference.length === 0 ||
            trimmedReference.length > 100) {
            throw createPaymentError(
                "Payment reference must contain 1 to 100 characters.",
                400,
                "INVALID_PAYMENT_REFERENCE"
            );
        }

        // References are unique across the festival after trimming and
        // ignoring case, including after rejection or voiding.
        const normalizedReference = trimmedReference.toLowerCase();

        let responseData;
        let idempotentReplay = false;

        await session.withTransaction(async () => {
            const { currentTime } = await lockFestivalForPayment(session);

            const invoice = await Invoice.findById(invoiceId).session(session);

            if (!invoice) {
                throw createPaymentError(
                    "Invoice not found.",
                    404,
                    "INVOICE_NOT_FOUND"
                );
            }

            // Only the workshop entrant or the captain recorded at
            // confirmation may pay. This is checked before reference
            // existence is revealed.
            if (!invoice.paymentAuthorizedUser ||
                invoice.paymentAuthorizedUser.toString() !==
                    req.user._id.toString()) {
                throw createPaymentError(
                    "You are not authorized to submit payment for this invoice.",
                    403,
                    "PAYMENT_NOT_AUTHORIZED"
                );
            }

            // Identical retry (same entry, payer, reference and amount)
            // returns the one recorded outcome without repeating
            // financial, audit or notification effects — even if that
            // payment has since been verified, rejected or voided.
            const existingWithReference = await Payment.findOne({
                normalizedReference
            }).session(session);

            if (existingWithReference) {
                if (isIdenticalSubmission(
                    existingWithReference,
                    invoice,
                    req.user._id,
                    paymentAmount
                )) {
                    idempotentReplay = true;
                    responseData = paymentSummary(
                        existingWithReference,
                        invoice,
                        { idempotentReplay: true }
                    );
                    return;
                }

                throw createPaymentError(
                    "This payment reference has already been used. Please use a fresh reference.",
                    409,
                    "PAYMENT_REFERENCE_TAKEN"
                );
            }

            // A refund transaction ID is a different operation: it
            // cannot be reused as a payment reference.
            const refundWithTransactionId = await Refund.findOne({
                normalizedTransactionId: normalizedReference
            }).session(session);
            if (refundWithTransactionId) {
                throw createPaymentError(
                    "This reference has already been used for a different operation. Please use a fresh reference.",
                    409,
                    "PAYMENT_REFERENCE_TAKEN"
                );
            }

            if (invoice.isVoided || invoice.status === "Voided") {
                throw createPaymentError(
                    "This invoice has been voided and cannot accept payments.",
                    409,
                    "INVOICE_VOIDED"
                );
            }

            await assertInvoicePayable({ invoice, session });

            if (invoice.status === "Paid" || invoice.balanceDue <= 0) {
                throw createPaymentError(
                    "This invoice has already been paid.",
                    409,
                    "INVOICE_SETTLED"
                );
            }

            if (paymentAmount !== invoice.balanceDue) {
                throw createPaymentError(
                    `Payment must be for the entire outstanding balance of PKR ${invoice.balanceDue}.`,
                    409,
                    "PAYMENT_AMOUNT_MISMATCH",
                    { balanceDue: invoice.balanceDue }
                );
            }

            const existingPendingPayment = await Payment.findOne({
                invoice: invoice._id,
                status: "Pending"
            }).session(session);

            if (existingPendingPayment) {
                throw createPaymentError(
                    "A payment for this invoice is already awaiting review.",
                    409,
                    "PAYMENT_ALREADY_PENDING",
                    {
                        payment: paymentSummary(
                            existingPendingPayment,
                            invoice
                        )
                    }
                );
            }

            const before = {
                paymentStatus: null,
                invoiceStatus: invoice.status,
                amountPaid: invoice.amountPaid,
                balanceDue: invoice.balanceDue
            };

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

            await auditPaymentOperation({
                actor: req.user._id,
                action: "PaymentSubmitted",
                payment,
                invoice,
                occurredAt: currentTime,
                before,
                after: {
                    paymentStatus: payment.status,
                    invoiceStatus: invoice.status,
                    amountPaid: invoice.amountPaid,
                    balanceDue: invoice.balanceDue,
                    submittedAt: payment.submittedAt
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
                await Notification.create(
                    notifications,
                    { session, ordered: true }
                );
            }

            responseData = paymentSummary(payment, invoice);
        });

        return res.status(idempotentReplay ? 200 : 201).json({
            success: true,
            message: idempotentReplay
                ? "This payment submission was already recorded."
                : "Payment submitted successfully. It is awaiting admin review.",
            idempotentReplay,
            payment: responseData
        });
    } catch (error) {
        // Unique-index races that escape transaction serialization are
        // reconciled against the recorded payment instead of being
        // reported as an ambiguous duplicate.
        if (error.code === 11000) {
            try {
                const normalizedReference =
                    String(req.body?.reference || "").trim().toLowerCase();
                const recorded = await Payment.findOne({
                    normalizedReference
                });

                if (recorded &&
                    recorded.invoice.toString() === req.params.invoiceId &&
                    recorded.participant.toString() ===
                        req.user._id.toString() &&
                    recorded.amount === Number(req.body?.amount)) {
                    const invoice = await Invoice.findById(recorded.invoice);
                    return res.status(200).json({
                        success: true,
                        message:
                            "This payment submission was already recorded.",
                        idempotentReplay: true,
                        payment: paymentSummary(recorded, invoice, {
                            idempotentReplay: true
                        })
                    });
                }

                if (recorded) {
                    return sendPaymentError(
                        res,
                        createPaymentError(
                            "This payment reference has already been used. Please use a fresh reference.",
                            409,
                            "PAYMENT_REFERENCE_TAKEN"
                        ),
                        "Failed to submit payment."
                    );
                }

                const pending = await Payment.findOne({
                    invoice: req.params.invoiceId,
                    status: "Pending"
                });

                if (pending) {
                    return sendPaymentError(
                        res,
                        createPaymentError(
                            "A payment for this invoice is already awaiting review.",
                            409,
                            "PAYMENT_ALREADY_PENDING",
                            { payment: paymentSummary(pending) }
                        ),
                        "Failed to submit payment."
                    );
                }
            } catch (reconcileError) {
                console.error(
                    "Submit payment reconciliation error:",
                    reconcileError
                );
            }
        }

        if (!error.statusCode) {
            console.error("Submit payment error:", error);
        }

        return sendPaymentError(
            res,
            error,
            "Failed to submit payment."
        );
    } finally {
        await session.endSession();
    }
};

export default submitPayment;
