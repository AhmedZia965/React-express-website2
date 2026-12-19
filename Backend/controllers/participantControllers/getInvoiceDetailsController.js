import mongoose from "mongoose";

import Invoice from "../../models/Invoice.js";
import Payment from "../../models/Payment.js";
import Refund from "../../models/Refund.js";
import EventRegistration from "../../models/EventRegistration.js";
import Event from "../../models/Event.js";
import {
    composeInvoiceStatement,
    enrichInvoice
} from "../../utils/invoiceStatement.js";

const getInvoiceDetails = async (req, res) => {
    try {
        const { invoiceId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(invoiceId)) {
            return res.status(400).json({
                success: false,
                code: "INVALID_INVOICE_ID",
                message: "Invalid invoice ID."
            });
        }

        const invoice = await Invoice.findOne({
            _id: invoiceId,
            participants: req.user._id
        }).lean();

        if (!invoice) {
            return res.status(404).json({
                success: false,
                code: "INVOICE_NOT_FOUND",
                message: "Invoice not found."
            });
        }

        const [payments, refunds, entry, event] = await Promise.all([
            Payment.find({ invoice: invoice._id })
                .sort({ submittedAt: -1 })
                .lean(),
            Refund.find({ invoice: invoice._id })
                .sort({ recordedAt: -1 })
                .populate("participant", "name email")
                .populate("payment", "amount reference")
                .lean(),
            EventRegistration.findById(invoice.entry)
                .select("status entryType teamName originalTeamName")
                .lean(),
            Event.findById(invoice.event)
                .select("code title isCancelled cancelledAt")
                .lean()
        ]);

        const options = {
            payments,
            refunds,
            entry,
            event,
            currentUserId: req.user._id
        };
        const statement = composeInvoiceStatement(invoice, options);
        const enrichedInvoice = enrichInvoice(invoice, options);

        return res.status(200).json({
            success: true,
            invoice: enrichedInvoice,
            statement,
            payments: statement.payments,
            refunds: statement.refunds,
            refundInstallments: statement.refundInstallments
        });
    } catch (error) {
        console.error("Get invoice details error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve invoice details."
        });
    }
};

export default getInvoiceDetails;
