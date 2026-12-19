import Invoice from "../../models/Invoice.js";
import Payment from "../../models/Payment.js";
import Refund from "../../models/Refund.js";
import EventRegistration from "../../models/EventRegistration.js";
import Event from "../../models/Event.js";
import { enrichInvoice } from "../../utils/invoiceStatement.js";

const groupByInvoice = (records) => {
    const grouped = new Map();
    for (const record of records) {
        const key = record.invoice.toString();
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push(record);
    }
    return grouped;
};

const getMyInvoices = async (req, res) => {
    try {
        // Statement access comes from the submitted-roster snapshot on the
        // invoice, so it survives withdrawal and cancellation.
        const invoices = await Invoice.find({
            participants: req.user._id
        })
            .sort({ issuedAt: -1 })
            .lean();

        const invoiceIds = invoices.map((invoice) => invoice._id);
        const entryIds = invoices.map((invoice) => invoice.entry);
        const eventIds = invoices.map((invoice) => invoice.event);

        const [payments, refunds, entries, events] = await Promise.all([
            Payment.find({ invoice: { $in: invoiceIds } })
                .sort({ submittedAt: -1 })
                .lean(),
            Refund.find({ invoice: { $in: invoiceIds } })
                .sort({ recordedAt: -1 })
                .populate("participant", "name email")
                .populate("payment", "amount reference")
                .lean(),
            EventRegistration.find({ _id: { $in: entryIds } })
                .select("status entryType teamName originalTeamName")
                .lean(),
            Event.find({ _id: { $in: eventIds } })
                .select("code title isCancelled cancelledAt")
                .lean()
        ]);

        const paymentsByInvoice = groupByInvoice(payments);
        const refundsByInvoice = groupByInvoice(refunds);
        const entryById = new Map(
            entries.map((entry) => [entry._id.toString(), entry])
        );
        const eventById = new Map(
            events.map((event) => [event._id.toString(), event])
        );

        const enriched = invoices.map((invoice) =>
            enrichInvoice(invoice, {
                payments:
                    paymentsByInvoice.get(invoice._id.toString()) || [],
                refunds:
                    refundsByInvoice.get(invoice._id.toString()) || [],
                entry: entryById.get(invoice.entry.toString()) || null,
                event: eventById.get(invoice.event.toString()) || null,
                currentUserId: req.user._id
            })
        );

        return res.status(200).json({
            success: true,
            count: enriched.length,
            invoices: enriched
        });
    } catch (error) {
        console.error("Get participant invoices error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve your invoices."
        });
    }
};

export default getMyInvoices;
