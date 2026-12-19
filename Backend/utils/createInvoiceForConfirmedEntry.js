import Invoice from "../models/Invoice.js";

const createInvoiceForConfirmedEntry = async (
    entry,
    event,
    confirmedAt,
    session
) => {
    // Prevent duplicate invoices for the same entry.
    const existingInvoice = await Invoice.findOne({
        entry: entry._id
    }).session(session);

    if (existingInvoice) {
        return existingInvoice;
    }

    if (entry.status !== "Confirmed") {
        throw new Error("An invoice can only be created for a confirmed entry.");
    }

    if (!event || !event.openingTime || !event.closingTime) {
        throw new Error("Event registration dates are unavailable.");
    }

    const fee = Number(event.fee);

    if (!Number.isFinite(fee) || fee < 0) {
        throw new Error("Event fee is invalid.");
    }

    const confirmationTime = new Date(confirmedAt);

    if (Number.isNaN(confirmationTime.getTime())) {
        throw new Error("Confirmation time is invalid.");
    }

    // Calculate the midpoint of this event's registration window.
    const openingTime = new Date(event.openingTime).getTime();
    const closingTime = new Date(event.closingTime).getTime();

    if (
        !Number.isFinite(openingTime) ||
        !Number.isFinite(closingTime) ||
        closingTime <= openingTime
    ) {
        throw new Error("Event registration window is invalid.");
    }

    const midpoint = (openingTime + closingTime) / 2;

    // A 20% discount applies only before the midpoint.
    const discountPercentage =
        confirmationTime.getTime() < midpoint ? 20 : 0;

    // Round to the nearest rupee, with halves rounded up.
    const discountAmount = Math.floor(
        (fee * discountPercentage) / 100 + 0.5
    );

    const amountDue = fee - discountAmount;

    // Snapshot the actual submitted roster.
    let participants = [];

    if (entry.entryType === "Individual") {
        participants = [entry.participant];
    } else if (entry.entryType === "Team") {
        participants = entry.members.map(member => member.participant);
    }

    // Remove duplicate participant IDs.
    participants = [
        ...new Map(
            participants.map(participant => [
                participant.toString(),
                participant
            ])
        ).values()
    ];

    if (participants.length === 0) {
        throw new Error("The submitted entry has no participants.");
    }

    // Preserve the person authorized to submit payment.
    const paymentAuthorizedUser =
        entry.entryType === "Individual"
            ? entry.participant
            : entry.originalCaptain || entry.captain;

    if (!paymentAuthorizedUser) {
        throw new Error("Payment authorization could not be determined.");
    }

    const [invoice] = await Invoice.create(
        [{
            entry: entry._id,
            event: event._id,
            eventCode: event.code,
            eventTitle: event.title,
            entryType: entry.entryType,
            teamName: entry.entryType === "Team" ? entry.teamName : null,
            participants,
            paymentAuthorizedUser,
            originalFee: fee,
            discountPercentage,
            discountAmount,
            amountDue,
            amountPaid: 0,
            balanceDue: amountDue,
            status: amountDue === 0 ? "Paid" : "Unpaid",
            confirmedAt: confirmationTime,
            issuedAt: confirmationTime
        }],
        { session }
    );

    return invoice;
};

export default createInvoiceForConfirmedEntry;