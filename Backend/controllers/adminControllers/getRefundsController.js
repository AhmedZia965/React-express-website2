import mongoose from "mongoose";

import Invoice from "../../models/Invoice.js";
import Payment from "../../models/Payment.js";
import Refund from "../../models/Refund.js";
import EventRegistration from "../../models/EventRegistration.js";

const escapeRegex = (value) =>
    value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Admin refund workspace: every invoice carrying a refund entitlement
// (or already-voided with verified money), with entitlement / paid /
// due recomputed from installment records, plus the installment
// history. Filters: q, eventId, invoiceId, entryId, onlyDue.
const getRefunds = async (req, res) => {
    try {
        const { q, eventId, invoiceId, entryId, onlyDue } = req.query;

        for (const [value, label] of [
            [eventId, "event"],
            [invoiceId, "invoice"],
            [entryId, "entry"]
        ]) {
            if (value && !mongoose.Types.ObjectId.isValid(value)) {
                return res.status(400).json({
                    success: false,
                    code: "INVALID_FILTER_ID",
                    message: `Invalid ${label} ID.`
                });
            }
        }

        const invoiceFilter = {
            $or: [
                { refundEntitlement: { $gt: 0 } },
                { isVoided: true }
            ]
        };
        if (eventId) invoiceFilter.event = eventId;
        if (invoiceId) invoiceFilter._id = invoiceId;
        if (entryId) invoiceFilter.entry = entryId;

        const invoices = await Invoice.find(invoiceFilter)
            .populate("paymentAuthorizedUser", "name email")
            .populate("participants", "name email")
            .populate("event", "code title isCancelled cancelledAt organizer")
            .sort({ updatedAt: -1 })
            .lean();

        const invoiceIds = invoices.map((invoice) => invoice._id);

        const [refunds, payments, entries] = await Promise.all([
            Refund.find({ invoice: { $in: invoiceIds } })
                .populate("participant", "name email")
                .populate("recordedBy", "name email")
                .sort({ recordedAt: -1 })
                .lean(),
            Payment.find({ invoice: { $in: invoiceIds } })
                .sort({ submittedAt: 1 })
                .lean(),
            EventRegistration.find({
                _id: { $in: invoices.map((invoice) => invoice.entry) }
            }).select("status entryType teamName originalTeamName withdrawalType withdrawalReason withdrawnAt")
                .lean()
        ]);

        const refundsByInvoice = new Map();
        for (const refund of refunds) {
            const key = refund.invoice.toString();
            if (!refundsByInvoice.has(key)) refundsByInvoice.set(key, []);
            refundsByInvoice.get(key).push(refund);
        }
        const paymentsByInvoice = new Map();
        for (const payment of payments) {
            const key = payment.invoice.toString();
            if (!paymentsByInvoice.has(key)) paymentsByInvoice.set(key, []);
            paymentsByInvoice.get(key).push(payment);
        }
        const entryById = new Map(
            entries.map((entry) => [entry._id.toString(), entry])
        );

        let formattedInvoices = invoices.map((invoice) => {
            const installments =
                refundsByInvoice.get(invoice._id.toString()) || [];
            const invoicePayments =
                paymentsByInvoice.get(invoice._id.toString()) || [];
            const refundPaid = installments.reduce(
                (total, refund) => total + refund.amount, 0);
            const refundDue = Math.max(
                0, (invoice.refundEntitlement || 0) - refundPaid);
            const verifiedAmount = invoicePayments
                .filter((payment) => payment.status === "Verified")
                .reduce((total, payment) => total + payment.amount, 0);
            const entry = entryById.get(invoice.entry?.toString());

            return {
                ...invoice,
                entryStatus: entry?.status || null,
                withdrawalType: entry?.withdrawalType || null,
                withdrawalReason: entry?.withdrawalReason || null,
                verifiedAmount,
                // Recomputed totals are authoritative for display.
                refundPaid,
                refundDue,
                refundStillDue: refundDue,
                overRefundedAmount: Math.max(
                    0, refundPaid - (invoice.refundEntitlement || 0)),
                refundInstallments: installments,
                refunds: installments,
                payments: invoicePayments.map((payment) => ({
                    _id: payment._id,
                    amount: payment.amount,
                    reference: payment.reference,
                    status: payment.status,
                    submittedAt: payment.submittedAt,
                    reviewedAt: payment.reviewedAt,
                    voidedAt: payment.voidedAt,
                    voidReason: payment.voidReason
                }))
            };
        });

        if (onlyDue === "true" || onlyDue === "1") {
            formattedInvoices = formattedInvoices.filter(
                (invoice) => invoice.refundDue > 0);
        }

        if (q && String(q).trim()) {
            const pattern = new RegExp(
                escapeRegex(String(q).trim()), "i");
            formattedInvoices = formattedInvoices.filter((invoice) => {
                const haystacks = [
                    invoice._id?.toString(),
                    invoice.entry?.toString(),
                    invoice.eventCode,
                    invoice.eventTitle,
                    invoice.teamName,
                    invoice.paymentAuthorizedUser?.name,
                    invoice.paymentAuthorizedUser?.email,
                    ...(invoice.refundInstallments || []).map(
                        (refund) => refund.transactionId)
                ];
                return haystacks.some(
                    (value) => value && pattern.test(String(value)));
            });
        }

        const visibleInvoiceIds = new Set(
            formattedInvoices.map((invoice) => invoice._id.toString()));
        const visibleRefunds = refunds.filter((refund) =>
            visibleInvoiceIds.has(refund.invoice.toString()));

        const totals = formattedInvoices.reduce(
            (acc, invoice) => ({
                refundEntitlement:
                    acc.refundEntitlement + (invoice.refundEntitlement || 0),
                refundPaid: acc.refundPaid + invoice.refundPaid,
                refundDue: acc.refundDue + invoice.refundDue
            }),
            { refundEntitlement: 0, refundPaid: 0, refundDue: 0 }
        );

        return res.status(200).json({
            success: true,
            count: formattedInvoices.length,
            totals,
            invoices: formattedInvoices,
            refunds: visibleRefunds
        });
    } catch (error) {
        console.error("Get refunds error:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to retrieve refunds."
        });
    }
};

export default getRefunds;
