import Invoice from "../models/Invoice.js";
import Payment from "../models/Payment.js";

export const requiredPresentCount = (submittedRosterSize) =>
    Math.ceil(Number(submittedRosterSize || 0) * 0.75);

const idString = (value) => {
    if (!value) return null;
    return (value._id || value).toString();
};

export const evaluateQualification = (entry, eventFormat, isFinalized) => {
    const submittedRosterSize =
        entry.submittedRosterSize || entry.members?.length || 0;
    const presentCount = (entry.members || []).filter(
        (member) => member.status === "Present"
    ).length;
    const absentCount = (entry.members || []).filter(
        (member) => member.status === "Absent"
    ).length;
    const pendingCount = (entry.members || []).filter(
        (member) => member.status === "Pending"
    ).length;
    const required = requiredPresentCount(submittedRosterSize);
    const captain = entry.originalCaptain
        ? (entry.members || []).find(
              (member) =>
                  idString(member.participant) ===
                  idString(entry.originalCaptain)
          )
        : null;
    const captainPresent = captain ? captain.status === "Present" : null;

    if (eventFormat !== "Competition") {
        return {
            status: "NotApplicable",
            eligibilityStatus: entry.eligibilityStatus || "Pending",
            isFinal: Boolean(isFinalized),
            submittedRosterSize,
            rosterSize: submittedRosterSize,
            presentCount,
            absentCount,
            pendingCount,
            requiredPresentCount: null,
            captainPresent,
            reason: null,
            exclusionReason: null
        };
    }

    let status = "Pending";
    let reason = null;

    if (isFinalized) {
        // Prefer the stored final decision; it is the immutable record.
        status =
            entry.eligibilityStatus === "Eligible" ||
            entry.eligibilityStatus === "Excluded"
                ? entry.eligibilityStatus
                : captainPresent && presentCount >= required
                  ? "Eligible"
                  : "Excluded";
        reason = status === "Excluded" ? entry.exclusionReason || null : null;

        if (status === "Excluded" && !reason) {
            const reasons = [];
            if (!captainPresent) {
                reasons.push("The original captain was absent.");
            }
            if (presentCount < required) {
                reasons.push(
                    `Only ${presentCount} of ${submittedRosterSize} original team members were present; at least ${required} were required.`
                );
            }
            reason = reasons.join(" ") || "The team did not qualify.";
        }
    }

    return {
        status,
        eligibilityStatus: isFinalized ? status : "Pending",
        isFinal: Boolean(isFinalized),
        submittedRosterSize,
        rosterSize: submittedRosterSize,
        presentCount,
        absentCount,
        pendingCount,
        requiredPresentCount: required,
        captainPresent,
        reason,
        exclusionReason: reason
    };
};

export const settlementForInvoice = (invoice, verifiedAmount = 0) => {
    if (!invoice) {
        return {
            status: "Missing",
            amountDue: null,
            amountPaid: null,
            verifiedAmount: 0,
            balanceDue: null,
            isFullyPaid: false,
            isFullySettled: false,
            settlementReason: "The entry invoice is missing."
        };
    }

    const amountDue = invoice.amountDue ?? 0;
    const amountPaid = invoice.amountPaid ?? 0;
    const balanceDue = invoice.balanceDue ?? null;
    const verified = verifiedAmount ?? 0;

    let settlementReason = null;
    if (invoice.isVoided || invoice.status === "Voided") {
        settlementReason = "The entry invoice has been voided.";
    } else if (invoice.status !== "Paid") {
        settlementReason = "The entry invoice is not fully paid.";
    } else if (balanceDue !== 0) {
        settlementReason = "The entry invoice still has an outstanding balance.";
    } else if (amountPaid < amountDue) {
        settlementReason =
            "The recorded paid amount does not cover the invoice charge.";
    } else if (verified < amountDue) {
        settlementReason =
            "Verified payments do not cover the invoice charge.";
    }

    const isFullySettled = settlementReason === null;

    return {
        status: invoice.status,
        amountDue,
        amountPaid,
        verifiedAmount: verified,
        balanceDue,
        // Preserve the historical meaning used by the existing UI.
        isFullyPaid: invoice.status === "Paid" && balanceDue === 0,
        isFullySettled,
        settlementReason
    };
};

export const loadAttendanceSettlement = async (attendance, session) => {
    const invoiceIds = [
        ...new Set(
            (attendance?.entries || []).map((entry) =>
                idString(entry.invoice)
            )
        )
    ].filter(Boolean);

    if (invoiceIds.length === 0) {
        return { invoiceById: new Map(), verifiedByInvoiceId: new Map() };
    }

    const invoiceQuery = Invoice.find({ _id: { $in: invoiceIds } });
    const paymentQuery = Payment.find({
        invoice: { $in: invoiceIds },
        status: "Verified"
    }).select("invoice amount");
    if (session) {
        invoiceQuery.session(session);
        paymentQuery.session(session);
    }
    const [invoices, verifiedPayments] = await Promise.all([
        invoiceQuery,
        paymentQuery
    ]);

    const verifiedByInvoiceId = new Map();
    for (const payment of verifiedPayments) {
        const key = idString(payment.invoice);
        verifiedByInvoiceId.set(
            key,
            (verifiedByInvoiceId.get(key) || 0) + (payment.amount || 0)
        );
    }

    return {
        invoiceById: new Map(
            invoices.map((invoice) => [invoice._id.toString(), invoice])
        ),
        verifiedByInvoiceId
    };
};

export const attendanceOpenEligibility = (event, festivalClock) => {
    if (!event) {
        return { canOpen: false, reason: "Event not found." };
    }
    if (event.isCancelled) {
        return {
            canOpen: false,
            reason: "Attendance cannot be opened for a cancelled event."
        };
    }
    if (!event.isPublished) {
        return {
            canOpen: false,
            reason: "Attendance can only be opened for a published event."
        };
    }
    const sessionStart = event.sessionStart
        ? new Date(event.sessionStart)
        : null;
    const sessionEnd = event.sessionEnd ? new Date(event.sessionEnd) : null;
    if (
        !event.isScheduled ||
        !event.venue ||
        ![1, 2, 3].includes(event.festivalDay) ||
        !sessionStart ||
        Number.isNaN(sessionStart.getTime()) ||
        !sessionEnd ||
        Number.isNaN(sessionEnd.getTime()) ||
        sessionEnd <= sessionStart
    ) {
        return {
            canOpen: false,
            reason: "Attendance can only be opened for a scheduled event."
        };
    }
    const clock = festivalClock ? new Date(festivalClock) : null;
    if (!clock || Number.isNaN(clock.getTime())) {
        return { canOpen: false, reason: "Festival clock is unavailable." };
    }
    if (!event.closingTime || clock < new Date(event.closingTime)) {
        return {
            canOpen: false,
            reason:
                "Attendance can only be opened after event registration closes."
        };
    }
    return { canOpen: true, reason: null };
};

export const buildAttendanceDto = (
    attendance,
    event,
    { invoiceById = new Map(), verifiedByInvoiceId = new Map() } = {}
) => {
    const eventFormat = attendance.eventFormat || event?.format || null;
    const entries = (attendance.entries || []).map((entry) => {
        const invoiceId = idString(entry.invoice);
        const invoice =
            invoiceById.get(invoiceId) ||
            (entry.invoice && typeof entry.invoice === "object"
                ? entry.invoice
                : null);
        const payment = settlementForInvoice(
            invoice,
            verifiedByInvoiceId.get(invoiceId) || 0
        );
        const qualification = evaluateQualification(
            entry,
            eventFormat,
            attendance.isFinalized
        );
        const members = (entry.members || []).map((member) => ({
            participant: member.participant,
            name: member.name,
            email: member.email,
            status: member.status,
            markedAt: member.markedAt,
            markedBy: member.markedBy,
            isCaptain: Boolean(
                entry.originalCaptain &&
                    idString(member.participant) ===
                        idString(entry.originalCaptain)
            ),
            canBeMarkedPresent: payment.isFullySettled,
            presentUnavailableReason: payment.isFullySettled
                ? null
                : payment.settlementReason
        }));

        return {
            registrationId: entry.registration,
            invoiceId: invoice?._id || entry.invoice || null,
            entryType: entry.entryType,
            teamName: entry.teamName,
            originalCaptain: entry.originalCaptain || null,
            submittedRosterSize: qualification.submittedRosterSize,
            rosterSize: qualification.rosterSize,
            presentCount: qualification.presentCount,
            absentCount: qualification.absentCount,
            pendingCount: qualification.pendingCount,
            requiredPresentCount: qualification.requiredPresentCount,
            captainPresent: qualification.captainPresent,
            eligibilityStatus: qualification.eligibilityStatus,
            exclusionReason: qualification.exclusionReason,
            qualification,
            payment,
            members
        };
    });

    const allMembers = entries.flatMap((entry) => entry.members);
    const pendingCount = allMembers.filter(
        (member) => member.status === "Pending"
    ).length;
    const summary = {
        totalEntries: entries.length,
        totalParticipants: allMembers.length,
        present: allMembers.filter((member) => member.status === "Present")
            .length,
        absent: allMembers.filter((member) => member.status === "Absent")
            .length,
        pending: pendingCount,
        unpaidEntries: entries.filter(
            (entry) => !entry.payment.isFullySettled
        ).length,
        eligibleEntries:
            eventFormat === "Competition"
                ? entries.filter(
                      (entry) => entry.qualification.status === "Eligible"
                  ).length
                : 0,
        excludedEntries:
            eventFormat === "Competition"
                ? entries.filter(
                      (entry) => entry.qualification.status === "Excluded"
                  ).length
                : 0
    };

    return {
        id: attendance._id,
        attendanceId: attendance._id,
        eventId: idString(attendance.event) || event?._id || null,
        eventCode: attendance.eventCode,
        eventTitle: attendance.eventTitle,
        eventFormat,
        openedBy: attendance.openedBy,
        openedById: idString(attendance.openedBy),
        openedAt: attendance.openedAt,
        schedule: attendance.scheduleSnapshot,
        entries,
        summary,
        pendingCount,
        attendanceVersion: attendance.attendanceVersion || 0,
        canEdit: !attendance.isFinalized,
        canEditReason: attendance.isFinalized
            ? "Finalized attendance cannot be changed."
            : null,
        canFinalize: !attendance.isFinalized && pendingCount === 0,
        canFinalizeReason: attendance.isFinalized
            ? "Attendance has already been finalized."
            : pendingCount > 0
              ? `${pendingCount} participant(s) still need to be marked Present or Absent.`
              : null,
        isFinalized: attendance.isFinalized,
        finalizedBy: attendance.finalizedBy,
        finalizedById: idString(attendance.finalizedBy),
        finalizedAt: attendance.finalizedAt,
        workshopCompleted:
            eventFormat === "Workshop" && attendance.isFinalized
    };
};

export const buildParticipantAttendanceOutcome = (
    attendance,
    event,
    entry,
    participantId
) => {
    const eventFormat = attendance.eventFormat || event?.format || null;
    const qualification = evaluateQualification(
        entry,
        eventFormat,
        attendance.isFinalized
    );
    const ownMember = (entry.members || []).find(
        (member) =>
            idString(member.participant) === idString(participantId)
    );
    if (!ownMember) return null;

    return {
        attendanceId: attendance._id,
        eventId: idString(attendance.event) || event?._id || null,
        eventCode: attendance.eventCode,
        eventTitle: attendance.eventTitle,
        eventFormat,
        registrationId: entry.registration,
        entryType: entry.entryType,
        teamName: entry.teamName,
        isFinalized: attendance.isFinalized,
        openedAt: attendance.openedAt,
        finalizedAt: attendance.finalizedAt,
        schedule: attendance.scheduleSnapshot,
        ownStatus: ownMember.status,
        isCaptain: Boolean(
            entry.originalCaptain &&
                idString(participantId) === idString(entry.originalCaptain)
        ),
        originalCaptain: entry.originalCaptain || null,
        submittedRosterSize: qualification.submittedRosterSize,
        rosterSize: qualification.rosterSize,
        presentCount: qualification.presentCount,
        absentCount: qualification.absentCount,
        pendingCount: qualification.pendingCount,
        requiredPresentCount: qualification.requiredPresentCount,
        captainPresent: qualification.captainPresent,
        eligibilityStatus: qualification.eligibilityStatus,
        exclusionReason: qualification.exclusionReason,
        qualification,
        workshopCompleted:
            eventFormat === "Workshop" && attendance.isFinalized
    };
};
