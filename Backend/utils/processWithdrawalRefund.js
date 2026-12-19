import Invoice from "../models/Invoice.js";
import Payment from "../models/Payment.js";
import Refund from "../models/Refund.js";
import AuditLog from "../models/AuditLog.js";
import Notification from "../models/Notification.js";
import createInvoiceForConfirmedEntry from "./createInvoiceForConfirmedEntry.js";

// Refund entitlement for a withdrawal, computed from verified payments
// only. The outstanding balance and any pending submission are voided.
// refundPaid is always recomputed from Refund records so a drifted
// stored total can never create or destroy entitlement.
const processWithdrawalRefund = async ({
    entry,
    event,
    actor,
    actorLabel = null,
    currentTime,
    reason,
    previousStatus = null,
    session
}) => {
    const refundPercentage =
        reason === "OrganizerWithdrawal" ? 100 : 90;

    let invoice = await Invoice.findOne({
        entry: entry._id
    }).session(session);

    if (!invoice && previousStatus === "Confirmed") {
        // Reconcile a confirmed entry missing its invoice instead of
        // silently granting zero refund: issue the statement from the
        // original confirmation time, then void it below. There can
        // be no payments against a non-existent invoice, so the
        // verified total is zero.
        const statusAfterWithdrawal = entry.status;
        entry.status = "Confirmed";
        try {
            invoice = await createInvoiceForConfirmedEntry(
                entry,
                event,
                entry.confirmedAt || currentTime,
                session
            );
        } finally {
            entry.status = statusAfterWithdrawal;
        }
        await entry.save({ session });
    }

    if (!invoice) {
        // Waiting entries legitimately have no invoice.
        return {
            invoiceId: null,
            verifiedTotal: 0,
            refundEntitlement: 0,
            refundPaid: 0,
            refundDue: 0,
            refundPercentage,
            voidedPayments: 0,
            alreadyVoided: false
        };
    }

    const refundRecords = await Refund.find({
        invoice: invoice._id
    }).session(session);
    const recordedRefundPaid = refundRecords.reduce(
        (total, refund) => total + refund.amount,
        0
    );

    const payments = await Payment.find({
        invoice: invoice._id
    }).session(session);
    const verifiedTotal = payments
        .filter((payment) => payment.status === "Verified")
        .reduce((total, payment) => total + payment.amount, 0);

    if (invoice.isVoided || invoice.status === "Voided") {
        // Reconcile an already-voided invoice safely instead of rolling
        // back: keep the recorded entitlement, correct refundPaid/due
        // from the Refund records, and repeat no void/notification
        // effects.
        const correctedDue = Math.max(
            0,
            (invoice.refundEntitlement || 0) - recordedRefundPaid
        );
        if (invoice.refundPaid !== recordedRefundPaid ||
            invoice.refundDue !== correctedDue ||
            invoice.balanceDue !== 0) {
            const before = {
                refundPaid: invoice.refundPaid,
                refundDue: invoice.refundDue,
                balanceDue: invoice.balanceDue
            };
            invoice.refundPaid = recordedRefundPaid;
            invoice.refundDue = correctedDue;
            invoice.balanceDue = 0;
            await invoice.save({ session });
            await AuditLog.create(
                [{
                    actorType: "System",
                    actor: null,
                    actorLabel: "System",
                    action: "RefundTotalsReconciled",
                    entityType: "Invoice",
                    entity: invoice._id,
                    event: event._id,
                    occurredAt: currentTime,
                    before,
                    after: {
                        refundPaid: invoice.refundPaid,
                        refundDue: invoice.refundDue,
                        balanceDue: invoice.balanceDue
                    },
                    details: { entryId: entry._id, reason }
                }],
                { session }
            );
        }
        return {
            invoiceId: invoice._id,
            verifiedTotal,
            refundEntitlement: invoice.refundEntitlement || 0,
            refundPaid: recordedRefundPaid,
            refundDue: correctedDue,
            refundPercentage: invoice.refundPercentage || refundPercentage,
            voidedPayments: 0,
            alreadyVoided: true
        };
    }

    const previousInvoice = {
        status: invoice.status,
        balanceDue: invoice.balanceDue,
        refundEntitlement: invoice.refundEntitlement,
        refundPaid: invoice.refundPaid,
        refundDue: invoice.refundDue,
        isVoided: invoice.isVoided
    };

    // Round halves up to the nearest rupee (integer arithmetic).
    const refundEntitlement = Math.floor(
        (verifiedTotal * refundPercentage + 50) / 100
    );

    const voidedPayments = [];

    for (const payment of payments) {
        if (payment.status !== "Pending") {
            continue;
        }

        const previousPaymentStatus = payment.status;

        payment.status = "Voided";
        payment.voidedAt = currentTime;
        payment.voidedBy = actor;
        payment.voidReason = reason;

        await payment.save({ session });

        voidedPayments.push({
            paymentId: payment._id,
            previousStatus: previousPaymentStatus,
            status: payment.status
        });

        const notifications = invoice.participants.map((recipient) => ({
            recipient,
            actor,
            event: event._id,
            entry: entry._id,
            eventCode: event.code,
            teamName: invoice.teamName,
            action: "PaymentVoided",
            title: "Pending payment cancelled",
            message:
                `A pending payment submission for ${event.title} has been cancelled because the entry was withdrawn.`,
            details: {
                paymentId: payment._id,
                invoiceId: invoice._id,
                reason
            },
            occurredAt: currentTime,
            notificationKey:
                `${payment._id}:PaymentVoided:${recipient}`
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
                actor,
                actorLabel,
                action: "PaymentVoided",
                entityType: "Payment",
                entity: payment._id,
                event: event._id,
                occurredAt: currentTime,
                before: { status: previousPaymentStatus },
                after: {
                    status: "Voided",
                    voidedAt: currentTime,
                    voidReason: reason
                }
            }],
            { session }
        );
    }

    invoice.status = "Voided";
    invoice.balanceDue = 0;
    invoice.isVoided = true;
    invoice.voidedAt = currentTime;
    invoice.voidReason = reason;
    invoice.refundPercentage = refundPercentage;
    invoice.refundEntitlement = refundEntitlement;
    invoice.refundPaid = recordedRefundPaid;
    invoice.refundDue = Math.max(
        0,
        refundEntitlement - recordedRefundPaid
    );

    await invoice.save({ session });

    await AuditLog.create(
        [{
            actorType: "User",
            actor,
            actorLabel,
            action: "WithdrawalRefundEntitlementSet",
            entityType: "Invoice",
            entity: invoice._id,
            event: event._id,
            occurredAt: currentTime,
            before: previousInvoice,
            after: {
                status: invoice.status,
                balanceDue: invoice.balanceDue,
                refundEntitlement: invoice.refundEntitlement,
                refundPaid: invoice.refundPaid,
                refundDue: invoice.refundDue,
                refundPercentage: invoice.refundPercentage,
                isVoided: invoice.isVoided,
                voidedAt: invoice.voidedAt,
                voidReason: invoice.voidReason
            },
            details: {
                entryId: entry._id,
                verifiedTotal,
                reason
            }
        }],
        { session }
    );

    return {
        invoiceId: invoice._id,
        verifiedTotal,
        refundEntitlement: invoice.refundEntitlement,
        refundPaid: invoice.refundPaid,
        refundDue: invoice.refundDue,
        refundPercentage,
        voidedPayments: voidedPayments.length,
        alreadyVoided: false
    };
};

export default processWithdrawalRefund;
