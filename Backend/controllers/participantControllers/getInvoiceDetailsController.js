
import mongoose from "mongoose";

import Invoice from "../../models/Invoice.js";
import Payment from "../../models/Payment.js";
import Refund from "../../models/Refund.js";

const getInvoiceDetails = async (req, res) => {
    try {
        const { invoiceId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(invoiceId)) {
            return res.status(400).json({
                success: false,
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
                message: "Invoice not found."
            });
        }

        const payments = await Payment.find({
            invoice: invoice._id
        })
            .sort({ submittedAt: -1 })
            .select(
                "amount reference status submittedAt reviewedAt rejectionReason"
            )
            .lean();

        const refunds = await Refund.find({
            invoice: invoice._id
        })
            .sort({ recordedAt: -1 })
            .select(
                "amount transactionId reason payment participant recordedAt"
            )
            .populate("participant", "name email")
            .populate("payment", "amount reference")
            .lean();

        return res.status(200).json({
            success: true,
            invoice,
            payments,
            refunds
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
