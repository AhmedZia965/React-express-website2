const plain = (value) => {
    if (!value) return value;
    return typeof value.toObject === "function"
        ? value.toObject()
        : value;
};

const idString = (value) => {
    if (!value) return null;
    const raw = plain(value);
    return String(raw._id ?? raw);
};

const sameTime = (left, right) => {
    if (!left || !right) return false;
    return new Date(left).getTime() === new Date(right).getTime();
};

export const cancellationContextForPayment = (payment, event) => {
    const paymentData = plain(payment) || {};
    const eventData = plain(event) || {};
    const eventCancelled = Boolean(eventData.isCancelled);
    const cancelledAt = eventData.cancelledAt || null;

    const verifiedBeforeCancellation = Boolean(
        eventCancelled &&
        paymentData.status === "Verified" &&
        paymentData.reviewedAt &&
        cancelledAt &&
        new Date(paymentData.reviewedAt).getTime() <=
            new Date(cancelledAt).getTime()
    );

    const pendingAtCancellation = Boolean(
        eventCancelled &&
        paymentData.status === "Voided" &&
        paymentData.voidReason === "EventCancellation" &&
        sameTime(paymentData.voidedAt, cancelledAt)
    );

    return {
        eventCancelled,
        cancelledAt,
        verifiedBeforeCancellation,
        pendingAtCancellation,
        label: verifiedBeforeCancellation
            ? "Verified before cancellation"
            : pendingAtCancellation
                ? "Pending at cancellation — voided"
                : null
    };
};

export const formatPayment = (payment, event = null) => {
    const data = { ...plain(payment) };
    const eventData = event || data.event;
    const cancellationContext =
        cancellationContextForPayment(data, eventData);

    return {
        ...data,
        id: idString(data._id),
        cancellationContext,
        verifiedBeforeCancellation:
            cancellationContext.verifiedBeforeCancellation,
        pendingAtCancellation:
            cancellationContext.pendingAtCancellation
    };
};

export const formatRefund = (refund) => {
    const data = { ...plain(refund) };
    return {
        ...data,
        id: idString(data._id)
    };
};

export const composeInvoiceStatement = (
    invoice,
    {
        payments = [],
        refunds = null,
        entry = null,
        event = null,
        currentUserId = null
    } = {}
) => {
    const data = plain(invoice) || {};
    const entryData = plain(entry) || {};
    const formattedPayments = payments.map((payment) =>
        formatPayment(payment, event)
    );
    const refundInstallments = (refunds || []).map(formatRefund);

    const verifiedAmount = payments.length > 0
        ? formattedPayments
            .filter((payment) => payment.status === "Verified")
            .reduce((total, payment) => total + Number(payment.amount || 0), 0)
        : Number(data.amountPaid || 0);

    const refundInstallmentsTotal = refundInstallments.reduce(
        (total, refund) => total + Number(refund.amount || 0),
        0
    );
    // Installment records are authoritative when supplied: stored
    // refundPaid/refundDue totals can drift, statements must reconcile.
    const refundEntitlement = Number(data.refundEntitlement || 0);
    const refundPaid = refunds === null
        ? Number(data.refundPaid || 0)
        : refundInstallmentsTotal;
    const refundDue = refunds === null
        ? Number(data.refundDue || 0)
        : Math.max(0, refundEntitlement - refundPaid);
    const overRefundedAmount = Math.max(
        0, refundPaid - refundEntitlement
    );

    const balanceDue = Number(data.balanceDue || 0);
    const isVoided = Boolean(data.isVoided || data.status === "Voided");
    const isSettled = Boolean(
        !isVoided &&
        balanceDue === 0 &&
        (data.status === "Paid" || Number(data.amountDue || 0) === 0)
    );

    return {
        invoiceId: idString(data._id),
        entryId: idString(data.entry),
        eventId: idString(data.event),
        eventCode: data.eventCode,
        eventTitle: data.eventTitle,
        entryType: data.entryType,
        teamName: data.teamName ?? null,
        entryStatus: entryData.status || null,
        originalFee: data.originalFee,
        discountPercentage: data.discountPercentage,
        discountAmount: data.discountAmount,
        charge: data.amountDue,
        amountDue: data.amountDue,
        verifiedAmount,
        amountPaid: data.amountPaid,
        balanceDue,
        outstandingBalance: balanceDue,
        status: data.status,
        isSettled,
        isVoided,
        voidedAt: data.voidedAt || null,
        voidReason: data.voidReason || null,
        refundEntitlement,
        refundPercentage: Number(data.refundPercentage || 0),
        refundPaid,
        refundInstallmentsTotal,
        refundDue,
        refundStillDue: refundDue,
        overRefundedAmount,
        confirmedAt: data.confirmedAt,
        issuedAt: data.issuedAt,
        paymentAuthorizedUser: data.paymentAuthorizedUser,
        isPaymentAuthorized: currentUserId
            ? idString(data.paymentAuthorizedUser) ===
                idString(currentUserId)
            : null,
        payments: formattedPayments,
        refunds: refundInstallments,
        refundInstallments
    };
};

// Additive enrichment: every original invoice field is preserved, and the
// composed statement plus convenience aliases are added alongside them.
export const enrichInvoice = (invoice, options = {}) => {
    const data = { ...plain(invoice) };
    const statement = composeInvoiceStatement(data, options);

    return {
        ...data,
        entryStatus: statement.entryStatus,
        verifiedAmount: statement.verifiedAmount,
        charge: statement.charge,
        outstandingBalance: statement.outstandingBalance,
        isSettled: statement.isSettled,
        isVoided: statement.isVoided,
        isPaymentAuthorized: statement.isPaymentAuthorized,
        refundPaid: statement.refundPaid,
        refundDue: statement.refundDue,
        refundStillDue: statement.refundStillDue,
        overRefundedAmount: statement.overRefundedAmount,
        statement,
        payments: statement.payments,
        refunds: statement.refunds,
        refundInstallments: statement.refundInstallments
    };
};

export const formatAdminPayment = (payment) => {
    const data = { ...plain(payment) };
    const invoice = plain(data.invoice) || {};
    const entry = plain(data.entry) || {};
    const formatted = formatPayment(data, data.event);

    const eventData = plain(data.event) || {};
    const invoiceVoided = Boolean(
        invoice.isVoided || invoice.status === "Voided"
    );
    const canReview = Boolean(
        data.status === "Pending" &&
        !eventData.isCancelled &&
        !invoiceVoided &&
        entry.status === "Confirmed"
    );

    return {
        ...formatted,
        canReview,
        reviewBlockedReason: canReview
            ? null
            : eventData.isCancelled
                ? "Event cancelled"
                : invoiceVoided
                    ? "Invoice voided"
                    : entry.status !== "Confirmed"
                        ? "Entry not confirmed"
                        : "Payment not pending",
        entryStatus: entry.status || null,
        invoiceSummary: invoice._id
            ? {
                _id: invoice._id,
                status: invoice.status,
                originalFee: invoice.originalFee,
                discountPercentage: invoice.discountPercentage,
                discountAmount: invoice.discountAmount,
                amountDue: invoice.amountDue,
                amountPaid: invoice.amountPaid,
                verifiedAmount: invoice.amountPaid,
                balanceDue: invoice.balanceDue,
                refundEntitlement: invoice.refundEntitlement,
                refundPaid: invoice.refundPaid,
                refundDue: invoice.refundDue,
                isVoided: Boolean(
                    invoice.isVoided || invoice.status === "Voided"
                ),
                voidedAt: invoice.voidedAt || null,
                voidReason: invoice.voidReason || null
            }
            : null
    };
};
