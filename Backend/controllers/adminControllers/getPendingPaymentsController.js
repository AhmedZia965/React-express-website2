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

        // Only actionable submissions belong in the review queue; a
        // pending payment on a cancelled event / voided invoice (legacy
        // or inconsistent state) must not be presented for verification.
        const formatted = payments
            .map(formatAdminPayment)
            .filter((payment) => payment.canReview);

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
