import AuditLog from "../models/AuditLog.js";
import Event from "../models/Event.js";
import EventRegistration from "../models/EventRegistration.js";
import Festival from "../models/Festival.js";

export const createPaymentError = (
    message,
    statusCode = 400,
    code = "PAYMENT_ERROR",
    details = null
) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    error.code = code;
    if (details) error.details = details;
    return error;
};

// Serialize financial decisions on the singleton festival document, the same
// coordination lock used by registration/scheduling. The festival clock is
// the authoritative timestamp for submissions, reviews and audit records.
export const lockFestivalForPayment = async (session) => {
    const festivalLock = await Festival.updateOne(
        { _id: "UNIVERSITY_TECH_FESTIVAL" },
        { $inc: { registrationVersion: 1 } },
        { session }
    );

    if (festivalLock.matchedCount !== 1) {
        throw createPaymentError(
            "Festival has not been configured.",
            404,
            "FESTIVAL_NOT_CONFIGURED"
        );
    }

    const festival = await Festival.findById(
        "UNIVERSITY_TECH_FESTIVAL"
    ).session(session);

    if (!festival) {
        throw createPaymentError(
            "Festival has not been configured.",
            404,
            "FESTIVAL_NOT_CONFIGURED"
        );
    }

    const currentTime = festival.festivalClock;

    if (!currentTime || Number.isNaN(new Date(currentTime).getTime())) {
        throw createPaymentError(
            "Festival clock is unavailable.",
            409,
            "FESTIVAL_CLOCK_UNAVAILABLE"
        );
    }

    return { festival, currentTime: new Date(currentTime) };
};

// Defense-in-depth for new payment decisions: even if invoice/payment state
// is inconsistent (e.g. a cancelled event whose invoice was never voided),
// a cancelled event, withdrawn entry or mismatched cross-reference can
// never accept or verify a payment. Recorded outcomes (identical submit
// retry, verified/rejected replay) are returned before this is called.
export const assertInvoicePayable = async ({ invoice, payment = null, session }) => {
    const [event, entry] = await Promise.all([
        Event.findById(invoice.event).session(session),
        EventRegistration.findById(invoice.entry).session(session)
    ]);

    if (!event || !entry ||
        entry.event.toString() !== invoice.event.toString() ||
        (payment && (
            payment.invoice.toString() !== invoice._id.toString() ||
            payment.entry.toString() !== invoice.entry.toString() ||
            payment.event.toString() !== invoice.event.toString() ||
            !invoice.paymentAuthorizedUser ||
            payment.participant.toString() !==
                invoice.paymentAuthorizedUser.toString()
        ))) {
        throw createPaymentError(
            "Payment records do not match this invoice. Manual review is required.",
            409,
            "PAYMENT_RECORD_MISMATCH"
        );
    }

    if (event.isCancelled) {
        throw createPaymentError(
            "This event has been cancelled and cannot accept or verify payments.",
            409,
            "EVENT_CANCELLED"
        );
    }

    if (entry.status !== "Confirmed") {
        throw createPaymentError(
            "This entry is not confirmed and cannot accept or verify payments.",
            409,
            "ENTRY_NOT_CONFIRMED"
        );
    }

    return { event, entry };
};

export const paymentSummary = (payment, invoice = null, extra = {}) => ({
    paymentId: payment._id,
    invoiceId: payment.invoice,
    entryId: payment.entry,
    eventId: payment.event,
    amount: payment.amount,
    reference: payment.reference,
    status: payment.status,
    paymentStatus: payment.status,
    submittedAt: payment.submittedAt,
    reviewedAt: payment.reviewedAt || null,
    reviewedBy: payment.reviewedBy || null,
    rejectionReason: payment.rejectionReason || null,
    voidedAt: payment.voidedAt || null,
    voidReason: payment.voidReason || null,
    ...(invoice
        ? {
            invoiceStatus: invoice.status,
            amountPaid: invoice.amountPaid,
            verifiedAmount: invoice.amountPaid,
            balanceDue: invoice.balanceDue
        }
        : {}),
    ...extra
});

export const auditPaymentOperation = async ({
    actor,
    action,
    payment,
    invoice,
    occurredAt,
    before,
    after,
    details = {},
    session
}) => {
    await AuditLog.create(
        [{
            actorType: "User",
            actor,
            action,
            entityType: "Payment",
            entity: payment._id,
            event: payment.event,
            occurredAt,
            before,
            after,
            details: {
                invoiceId: invoice?._id || payment.invoice,
                entryId: payment.entry,
                amount: payment.amount,
                reference: payment.reference,
                ...details
            }
        }],
        { session }
    );
};

export const sendPaymentError = (res, error, fallbackMessage) => {
    // Business errors carry a statusCode and a client-safe message;
    // anything else is internal and must not leak its message.
    if (!error.statusCode) {
        return res.status(500).json({
            success: false,
            code: "INTERNAL_ERROR",
            message: fallbackMessage
        });
    }
    return res.status(error.statusCode).json({
        success: false,
        code: error.code || "PAYMENT_ERROR",
        message: error.message || fallbackMessage,
        ...(error.details ? { details: error.details } : {}),
        ...(error.details?.payment
            ? { payment: error.details.payment }
            : {})
    });
};
