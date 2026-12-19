import Payment from "../../models/Payment.js";
import { formatAdminPayment } from "../../utils/invoiceStatement.js";

const getPendingPayments = async (req, res) => {
    try {
        const payments = await Payment.find({
            status: "Pending"
        })
            .populate("participant", "name email")
            .populate("event", "code title isCancelled cancelledAt organizer")
            .populate(
                "entry",
                "entryType teamName originalTeamName status participant captain originalCaptain"
            )
            .populate(
                "invoice",
                "status originalFee discountPercentage discountAmount " +
                "amountDue amountPaid balanceDue refundEntitlement " +
                "refundPaid refundDue isVoided voidedAt voidReason " +
                "eventCode eventTitle"
            )
            .populate("reviewedBy", "name email")
            .sort({ submittedAt: 1 })
            .lean();

        const formatted = payments.map(formatAdminPayment);

        return res.status(200).json({
            success: true,
            count: formatted.length,
            payments: formatted
        });
    } catch (error) {
        console.error("Get pending payments error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve pending payments."
        });
    }
};

export default getPendingPayments;
