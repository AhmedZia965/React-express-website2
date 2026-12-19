import Invoice from "../models/Invoice.js";
import AuditLog from "../models/AuditLog.js";

// Round halves up using integer arithmetic: a discounted charge is
// fee * 80 / 100, so floor((fee * 80 + 50) / 100) is exact for whole-rupee
// fees and never depends on binary floating-point representation.
export const calculateInvoiceCharge = (fee, discountPercentage) => {
    if (!Number.isSafeInteger(fee) || fee < 0) {
        throw new Error("Event fee is invalid.");
    }

    const amountDue = discountPercentage === 20
        ? Math.floor((fee * 80 + 50) / 100)
        : fee;

    return {
        amountDue,
        discountAmount: fee - amountDue
    };
};

const uniqueIds = (ids) => [
    ...new Map(
        ids
            .filter(Boolean)
            .map((id) => [id.toString(), id])
    ).values()
];

const validateExistingInvoice = (invoice, entry, event) => {
    if (invoice.event.toString() !== event._id.toString()) {
        throw new Error(
            "Existing invoice does not belong to this entry's event."
        );
    }

    const moneyFields = [
        "originalFee",
        "discountAmount",
        "amountDue",
        "amountPaid",
        "balanceDue"
    ];

    for (const field of moneyFields) {
        if (!Number.isSafeInteger(invoice[field]) || invoice[field] < 0) {
            throw new Error(
                "Existing invoice amounts are invalid. Manual review is required."
            );
        }
    }

    if (!Array.isArray(invoice.participants) ||
        invoice.participants.length === 0 ||
        !invoice.paymentAuthorizedUser) {
        throw new Error(
            "Existing invoice statement access is invalid. Manual review is required."
        );
    }

    // Exactly one invoice per entry: a later duplicate confirmation path
    // returns the original invoice untouched, so its original confirmation
    // time and charge can never be recalculated. A voided invoice attached
    // to a still-confirmed entry is inconsistent and must not be revived
    // silently.
    if (entry.status === "Confirmed" &&
        (invoice.isVoided || invoice.status === "Voided")) {
        throw new Error(
            "This confirmed entry's invoice has been voided. Manual review is required."
        );
    }

    return invoice;
};

const createInvoiceForConfirmedEntry = async (
    entry,
    event,
    confirmedAt,
    session
) => {
    if (!entry || !event) {
        throw new Error("Entry and event are required to issue an invoice.");
    }

    // Prevent duplicate invoices for the same entry.
    const existingInvoice = await Invoice.findOne({
        entry: entry._id
    }).session(session);

    if (existingInvoice) {
        return validateExistingInvoice(existingInvoice, entry, event);
    }

    if (entry.status !== "Confirmed") {
        throw new Error("An invoice can only be created for a confirmed entry.");
    }

    if (event.isCancelled) {
        throw new Error(
            "A cancelled event cannot issue new invoices."
        );
    }

    if (!event.openingTime || !event.closingTime) {
        throw new Error("Event registration dates are unavailable.");
    }

    const fee = Number(event.fee);

    if (!Number.isSafeInteger(fee) || fee < 0) {
        throw new Error("Event fee is invalid.");
    }

    // The original confirmation time recorded on the entry determines the
    // charge. For a waiting-list entry that is the promotion time, not the
    // time it joined the queue.
    const confirmationTime = new Date(entry.confirmedAt || confirmedAt);

    if (Number.isNaN(confirmationTime.getTime())) {
        throw new Error("Confirmation time is invalid.");
    }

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

    // A 20% discount applies only strictly before the midpoint.
    const discountPercentage =
        confirmationTime.getTime() < midpoint ? 20 : 0;

    const { amountDue, discountAmount } =
        calculateInvoiceCharge(fee, discountPercentage);

    // Preserve the person authorized to submit payment: the workshop
    // entrant, or the captain recorded at confirmation for a team.
    const paymentAuthorizedUser =
        entry.entryType === "Individual"
            ? entry.participant
            : entry.originalCaptain || entry.captain || entry.participant;

    if (!paymentAuthorizedUser) {
        throw new Error("Payment authorization could not be determined.");
    }

    // Snapshot the submitted roster. Team entries use originalMembers (the
    // roster as submitted) so later roster changes cannot remove anyone's
    // statement access; the recorded captain is always included.
    let participants = [];

    if (entry.entryType === "Individual") {
        participants = [entry.participant];
    } else if (entry.entryType === "Team") {
        const submittedRoster =
            Array.isArray(entry.originalMembers) &&
            entry.originalMembers.length > 0
                ? entry.originalMembers
                : entry.members || [];

        participants = [
            ...submittedRoster.map((member) => member.participant),
            paymentAuthorizedUser
        ];
    }

    participants = uniqueIds(participants);

    if (participants.length === 0) {
        throw new Error("The submitted entry has no participants.");
    }

    const [invoice] = await Invoice.create(
        [{
            entry: entry._id,
            event: event._id,
            eventCode: event.code,
            eventTitle: event.title,
            entryType: entry.entryType,
            teamName: entry.entryType === "Team"
                ? entry.originalTeamName || entry.teamName
                : null,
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

    await AuditLog.create(
        [{
            actorType: "System",
            actor: null,
            actorLabel: "System",
            action: "InvoiceIssued",
            entityType: "Invoice",
            entity: invoice._id,
            event: event._id,
            occurredAt: confirmationTime,
            before: null,
            after: {
                status: invoice.status,
                originalFee: invoice.originalFee,
                discountPercentage: invoice.discountPercentage,
                discountAmount: invoice.discountAmount,
                amountDue: invoice.amountDue,
                balanceDue: invoice.balanceDue,
                confirmedAt: invoice.confirmedAt
            },
            details: {
                entryId: entry._id,
                entryType: entry.entryType,
                paymentAuthorizedUser
            }
        }],
        { session }
    );

    return invoice;
};

export default createInvoiceForConfirmedEntry;
