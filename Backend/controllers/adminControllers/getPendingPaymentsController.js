import Payment from "../../models/Payment.js";

const getPendingPayments = async (req, res) => {
    try {
        const payments = await Payment.find({
            status: "Pending"
        })
            .populate("participant", "name email")
            .populate("event", "code title")
            .populate("entry", "entryType teamName")
            .sort({ submittedAt: 1 })
            .lean();

        return res.status(200).json({
            success: true,
            count: payments.length,
            payments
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