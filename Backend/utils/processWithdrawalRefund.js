
import Invoice from "../models/Invoice.js";
import Payment from "../models/Payment.js";
import AuditLog from "../models/AuditLog.js";
import Notification from "../models/Notification.js";

const processWithdrawalRefund = async ({
    entry,
    event,
    actor,
    currentTime,
    reason,
    session
}) => {
    const invoice = await Invoice.findOne({
        entry: entry._id
    }).session(session);

    // Waiting entries may not have an invoice.
    if (!invoice) {
        return {
            invoiceId: null,
            refundEntitlement: 0,
            refundDue: 0,
            voidedPayments: 0
        };
    }

    if (invoice.isVoided) {
        throw new Error("This invoice has already been voided.");
    }

    const previousInvoice = {
        status: invoice.status,
        balanceDue: invoice.balanceDue,
        refundEntitlement: invoice.refundEntitlement,
        refundPaid: invoice.refundPaid,
        refundDue: invoice.refundDue,
        isVoided: invoice.isVoided
    };

    const payments = await Payment.find({
        invoice: invoice._id
    }).session(session);

    const verifiedPayments = payments.filter(
        payment => payment.status === "Verified"
    );

    const verifiedTotal = verifiedPayments.reduce(
        (total, payment) => total + payment.amount,
        0
    );

    const refundPercentage =
        reason === "OrganizerWithdrawal" ? 100 : 90;

    // Round halves up to the nearest rupee.
    const refundEntitlement = Math.floor(
        (verifiedTotal * refundPercentage) / 100 + 0.5
    );

    const voidedPayments = [];

    for (const payment of payments) {
        if (payment.status !== "Pending") {
            continue;
        }

        const previousStatus = payment.status;

        payment.status = "Voided";
        payment.voidedAt = currentTime;
        payment.voidedBy = actor;
        payment.voidReason = reason;

        await payment.save({ session });

        voidedPayments.push({
            paymentId: payment._id,
            previousStatus,
            status: payment.status
        });

        const notifications = invoice.participants.map(recipient => ({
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
            await Notification.create(notifications, { session, ordered: true });
        }

        await AuditLog.create(
            [{
                actorType: "User",
                actor,
                action: "PaymentVoided",
                entityType: "Payment",
                entity: payment._id,
                event: event._id,
                occurredAt: currentTime,
                before: { status: previousStatus },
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
    invoice.refundDue = Math.max(
        0,
        refundEntitlement - invoice.refundPaid
    );

    await invoice.save({ session });

    await AuditLog.create(
        [{
            actorType: "User",
            actor,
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
            }
        }],
        { session }
    );

    return {
        invoiceId: invoice._id,
        refundEntitlement: invoice.refundEntitlement,
        refundPaid: invoice.refundPaid,
        refundDue: invoice.refundDue,
        refundPercentage,
        voidedPayments: voidedPayments.length
    };
};

export default processWithdrawalRefund;
