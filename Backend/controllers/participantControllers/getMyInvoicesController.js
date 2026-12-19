import Invoice from "../../models/Invoice.js";

const getMyInvoices = async (req, res) => {
    try {
        const invoices = await Invoice.find({
            participants: req.user._id
        })
            .sort({ issuedAt: -1 })
            .lean();

        return res.status(200).json({
            success: true,
            count: invoices.length,
            invoices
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