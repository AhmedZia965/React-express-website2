import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";

process.env.JWT_SECRET = "section5-test-secret";

const { createApp } = await import("../server.js");
const { default: Festival } = await import("../models/Festival.js");
const { default: User } = await import("../models/User.js");
const { default: Event } = await import("../models/Event.js");
const { default: EventRegistration } =
    await import("../models/EventRegistration.js");
const { default: Invoice } = await import("../models/Invoice.js");
const { default: Payment } = await import("../models/Payment.js");
const { default: Refund } = await import("../models/Refund.js");
const { default: Notification } = await import("../models/Notification.js");
const { default: AuditLog } = await import("../models/AuditLog.js");
const {
    default: createInvoiceForConfirmedEntry,
    calculateInvoiceCharge
} = await import("../utils/createInvoiceForConfirmedEntry.js");

let replSet, server, base, admin, organizer;
let counter = 0;

const OPENING = new Date("2027-01-01T09:00:00+05:00");
const CLOSING = new Date("2027-01-11T09:00:00+05:00");
const MIDPOINT = new Date("2027-01-06T09:00:00+05:00");

const call = async (path, { method = "GET", token, body } = {}) => {
    const response = await fetch(`${base}${path}`, {
        method,
        headers: {
            ...(body ? { "Content-Type": "application/json" } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: body ? JSON.stringify(body) : undefined
    });
    return { status: response.status, data: await response.json() };
};

const tokenFor = (user) =>
    jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET);

const makeUser = async (role = "Participant", division = "B") => {
    counter += 1;
    const user = await User.create({
        name: `Section5 User ${counter}`,
        email: `section5-${counter}@test.local`,
        password: "test-password-hash",
        role,
        ...(role === "Participant" ? { university: "U", division } : {})
    });
    return { user, token: tokenFor(user) };
};

const makeEvent = async (overrides = {}) => {
    counter += 1;
    return Event.create({
        code: `S5E${String(counter).padStart(3, "0")}`,
        title: `Section5 Event ${counter}`,
        description: "Test event",
        format: "Workshop",
        capacity: 10,
        fee: 1000,
        openingTime: OPENING,
        closingTime: CLOSING,
        organizer: organizer.user._id,
        isPublished: true,
        isScheduled: false,
        ...overrides
    });
};

const setClock = (date) =>
    Festival.updateOne(
        { _id: "UNIVERSITY_TECH_FESTIVAL" },
        { $set: { festivalClock: date } }
    );

const register = async (event, participant) => {
    const result = await call("/api/participant/registrations", {
        method: "POST",
        token: participant.token,
        body: { eventId: event._id }
    });
    assert.equal(result.status, 201, JSON.stringify(result.data));
    const entry = await EventRegistration.findOne({
        event: event._id,
        participant: participant.user._id
    }).sort({ createdAt: -1 });
    const invoice = entry
        ? await Invoice.findOne({ entry: entry._id })
        : null;
    return { result, entry, invoice };
};

const submitPayment = (invoiceId, token, amount, reference) =>
    call(`/api/participant/invoices/${invoiceId}/payments`, {
        method: "POST",
        token,
        body: { amount, reference }
    });

const verifyPayment = (paymentId) =>
    call(`/api/admin/payments/${paymentId}/verify`, {
        method: "PUT",
        token: admin.token
    });

const rejectPayment = (paymentId, reason) =>
    call(`/api/admin/payments/${paymentId}/reject`, {
        method: "PUT",
        token: admin.token,
        body: { reason }
    });

const directInvoice = async (event, participant, overrides = {}) => {
    const entry = await EventRegistration.create({
        event: event._id,
        entryType: "Individual",
        participant: participant.user._id,
        status: "Confirmed",
        submissionDivision: participant.user.division || "B",
        submittedAt: OPENING,
        confirmedAt: new Date("2027-01-02T09:00:00+05:00"),
        ...overrides
    });

    const session = await mongoose.startSession();
    let invoice;
    try {
        await session.withTransaction(async () => {
            invoice = await createInvoiceForConfirmedEntry(
                entry,
                event,
                entry.confirmedAt,
                session
            );
        });
    } finally {
        await session.endSession();
    }
    return { entry, invoice };
};

before(async () => {
    replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: "wiredTiger" }
    });
    await mongoose.connect(replSet.getUri("techfest-test5"));

    admin = await makeUser("Admin");
    organizer = await makeUser("Organizer");

    await Festival.create({
        name: "University Technology Festival",
        startDate: new Date("2027-01-10T00:00:00+05:00"),
        endDate: new Date("2027-01-12T23:59:59+05:00"),
        festivalClock: new Date("2027-01-01T10:00:00+05:00"),
        configuredBy: admin.user._id
    });

    server = createApp().listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    server?.close();
    await mongoose.disconnect();
    await replSet?.stop();
});

test("discount is strictly before midpoint; unscheduled confirmation gets one invoice", async () => {
    // Exact integer rounding of the discounted charge.
    assert.deepEqual(calculateInvoiceCharge(1000, 20),
        { amountDue: 800, discountAmount: 200 });
    assert.deepEqual(calculateInvoiceCharge(999, 20),
        { amountDue: 799, discountAmount: 200 });
    assert.deepEqual(calculateInvoiceCharge(3, 20),
        { amountDue: 2, discountAmount: 1 });
    assert.deepEqual(calculateInvoiceCharge(1, 20),
        { amountDue: 1, discountAmount: 0 });
    assert.deepEqual(calculateInvoiceCharge(1000, 0),
        { amountDue: 1000, discountAmount: 0 });

    await setClock(new Date(MIDPOINT.getTime() - 1));
    const early = await makeUser();
    const earlyEvent = await makeEvent();
    const earlyReg = await register(earlyEvent, early);
    assert.equal(earlyEvent.isScheduled, false);
    assert.ok(earlyReg.invoice);
    assert.equal(earlyReg.invoice.discountPercentage, 20);
    assert.equal(earlyReg.invoice.amountDue, 800);
    assert.equal(
        await Invoice.countDocuments({ entry: earlyReg.entry._id }),
        1
    );

    await setClock(MIDPOINT);
    const exact = await makeUser();
    const exactReg = await register(await makeEvent(), exact);
    assert.equal(exactReg.invoice.discountPercentage, 0);
    assert.equal(exactReg.invoice.amountDue, 1000);

    await setClock(new Date(MIDPOINT.getTime() + 1000));
    const late = await makeUser();
    const lateReg = await register(await makeEvent(), late);
    assert.equal(lateReg.invoice.discountPercentage, 0);
    assert.equal(lateReg.invoice.amountDue, 1000);
});

test("waiting-list promotion confirmation time determines charge; duplicate invoice path does not recalculate", async () => {
    await setClock(new Date("2027-01-02T09:00:00+05:00"));
    const holder = await makeUser();
    const waiter = await makeUser();
    const event = await makeEvent({ capacity: 1 });

    const holderReg = await register(event, holder);
    const waiterReg = await register(event, waiter);
    assert.equal(waiterReg.entry.status, "Waiting");
    assert.equal(waiterReg.invoice, null);

    // Promotion happens after the midpoint even though the waiter queued
    // before it, so no discount applies.
    await setClock(new Date("2027-01-07T09:00:00+05:00"));
    const withdrawn = await call(
        `/api/participant/registrations/${holderReg.entry._id}/withdraw`,
        { method: "PUT", token: holder.token }
    );
    assert.equal(withdrawn.status, 200, JSON.stringify(withdrawn.data));

    const promoted = await EventRegistration.findById(waiterReg.entry._id);
    assert.equal(promoted.status, "Confirmed");
    const invoice = await Invoice.findOne({ entry: promoted._id });
    assert.ok(invoice);
    assert.equal(invoice.discountPercentage, 0);
    assert.equal(invoice.amountDue, 1000);
    assert.equal(
        new Date(invoice.confirmedAt).getTime(),
        new Date("2027-01-07T09:00:00+05:00").getTime()
    );

    // A duplicate confirmation path with an earlier time returns the
    // original invoice untouched.
    const session = await mongoose.startSession();
    try {
        await session.withTransaction(async () => {
            const again = await createInvoiceForConfirmedEntry(
                promoted,
                event,
                new Date("2027-01-02T09:00:00+05:00"),
                session
            );
            assert.equal(again._id.toString(), invoice._id.toString());
            assert.equal(again.amountDue, 1000);
        });
    } finally {
        await session.endSession();
    }
    assert.equal(await Invoice.countDocuments({ entry: promoted._id }), 1);
});

test("zero-charge invoice is settled immediately and accepts no payment", async () => {
    await setClock(new Date("2027-01-02T09:00:00+05:00"));
    const participant = await makeUser();
    const { invoice } = await register(
        await makeEvent({ fee: 0 }),
        participant
    );

    assert.equal(invoice.amountDue, 0);
    assert.equal(invoice.balanceDue, 0);
    assert.equal(invoice.status, "Paid");

    const details = await call(
        `/api/participant/invoices/${invoice._id}`,
        { token: participant.token }
    );
    assert.equal(details.status, 200);
    assert.equal(details.data.statement.isSettled, true);
    assert.equal(details.data.statement.verifiedAmount, 0);

    const submitted = await submitPayment(
        invoice._id, participant.token, 1, "ZERO-1"
    );
    assert.equal(submitted.status, 409);
    assert.equal(submitted.data.code, "INVOICE_SETTLED");
});

test("recorded captain pays; submitted roster keeps statement access", async () => {
    await setClock(new Date("2027-01-02T09:00:00+05:00"));
    const captain = await makeUser();
    const member = await makeUser();
    const outsider = await makeUser();
    const event = await makeEvent({ format: "Competition" });

    const entry = await EventRegistration.create({
        event: event._id,
        entryType: "Team",
        teamName: "Snapshot Team",
        originalTeamName: "Snapshot Team",
        participant: captain.user._id,
        // Captaincy later transferred in the live roster; payment rights
        // and statement access stay with the submitted roster.
        captain: outsider.user._id,
        originalCaptain: captain.user._id,
        members: [
            { participant: captain.user._id, division: "B" },
            { participant: outsider.user._id, division: "A" }
        ],
        originalMembers: [
            { participant: captain.user._id, division: "B" },
            { participant: member.user._id, division: "A" }
        ],
        status: "Confirmed",
        rosterLocked: true,
        submissionDivision: "B",
        submittedAt: OPENING,
        confirmedAt: new Date("2027-01-02T09:00:00+05:00")
    });

    const session = await mongoose.startSession();
    let invoice;
    try {
        await session.withTransaction(async () => {
            invoice = await createInvoiceForConfirmedEntry(
                entry, event, entry.confirmedAt, session
            );
        });
    } finally {
        await session.endSession();
    }

    const participantIds = invoice.participants.map(String);
    assert.ok(participantIds.includes(captain.user._id.toString()));
    assert.ok(participantIds.includes(member.user._id.toString()));
    assert.ok(!participantIds.includes(outsider.user._id.toString()));
    assert.equal(
        invoice.paymentAuthorizedUser.toString(),
        captain.user._id.toString()
    );

    const memberView = await call(
        `/api/participant/invoices/${invoice._id}`,
        { token: member.token }
    );
    assert.equal(memberView.status, 200);
    assert.equal(memberView.data.statement.isPaymentAuthorized, false);

    const outsiderView = await call(
        `/api/participant/invoices/${invoice._id}`,
        { token: outsider.token }
    );
    assert.equal(outsiderView.status, 404);

    const memberPay = await submitPayment(
        invoice._id, member.token, invoice.balanceDue, "TEAM-MEMBER-1"
    );
    assert.equal(memberPay.status, 403);
    assert.equal(memberPay.data.code, "PAYMENT_NOT_AUTHORIZED");

    const captainPay = await submitPayment(
        invoice._id, captain.token, invoice.balanceDue, "TEAM-CAPTAIN-1"
    );
    assert.equal(captainPay.status, 201, JSON.stringify(captainPay.data));
});

test("exact balance, one pending, reference uniqueness, rejection and fresh reference", async () => {
    await setClock(new Date("2027-01-02T09:00:00+05:00"));
    const participant = await makeUser();
    const other = await makeUser();
    const { invoice } = await register(await makeEvent(), participant);
    const { invoice: otherInvoice } =
        await register(await makeEvent(), other);
    assert.equal(invoice.balanceDue, 800);

    const wrongAmount = await submitPayment(
        invoice._id, participant.token, 799, "REF-WRONG-AMOUNT"
    );
    assert.equal(wrongAmount.status, 409);
    assert.equal(wrongAmount.data.code, "PAYMENT_AMOUNT_MISMATCH");

    const submitted = await submitPayment(
        invoice._id, participant.token, 800, "  Ref-Alpha  "
    );
    assert.equal(submitted.status, 201, JSON.stringify(submitted.data));
    const paymentId = submitted.data.payment.paymentId;

    // Identical retry: same recorded outcome, no duplicate effects.
    const retry = await submitPayment(
        invoice._id, participant.token, 800, "ref-alpha"
    );
    assert.equal(retry.status, 200);
    assert.equal(retry.data.idempotentReplay, true);
    assert.equal(retry.data.payment.paymentId, paymentId);
    assert.equal(
        await Payment.countDocuments({ invoice: invoice._id }),
        1
    );
    assert.equal(
        await Notification.countDocuments({
            entry: invoice.entry,
            action: "PaymentSubmitted"
        }),
        1
    );
    assert.equal(
        await AuditLog.countDocuments({
            entity: paymentId,
            action: "PaymentSubmitted"
        }),
        1
    );

    const secondPending = await submitPayment(
        invoice._id, participant.token, 800, "REF-BETA"
    );
    assert.equal(secondPending.status, 409);
    assert.equal(secondPending.data.code, "PAYMENT_ALREADY_PENDING");

    const noReason = await rejectPayment(paymentId, "   ");
    assert.equal(noReason.status, 400);
    assert.equal(noReason.data.code, "REJECTION_REASON_REQUIRED");

    const rejected = await rejectPayment(paymentId, "Reference not found");
    assert.equal(rejected.status, 200, JSON.stringify(rejected.data));
    assert.equal(rejected.data.payment.status, "Rejected");

    const rejectedRetry = await rejectPayment(
        paymentId, "Reference not found"
    );
    assert.equal(rejectedRetry.status, 200);
    assert.equal(rejectedRetry.data.idempotentReplay, true);
    assert.equal(
        await Notification.countDocuments({
            entry: invoice.entry,
            action: "PaymentRejected"
        }),
        1
    );
    assert.equal(
        await AuditLog.countDocuments({
            entity: paymentId,
            action: "PaymentRejected"
        }),
        1
    );

    const rejectedDifferent = await rejectPayment(
        paymentId, "A different reason"
    );
    assert.equal(rejectedDifferent.status, 409);
    assert.equal(rejectedDifferent.data.code, "PAYMENT_ALREADY_REVIEWED");

    // The rejected reference stays reserved, case/trim-insensitively.
    const reused = await submitPayment(
        invoice._id, participant.token, 800, "REF-ALPHA"
    );
    // Same entry/payer/amount/reference is the identical recorded
    // submission, so it replays the rejected outcome instead of creating
    // a new payment.
    assert.equal(reused.status, 200);
    assert.equal(reused.data.payment.status, "Rejected");
    assert.equal(
        await Payment.countDocuments({ invoice: invoice._id }),
        1
    );

    // Another entry cannot use that reference at all.
    const stolen = await submitPayment(
        otherInvoice._id, other.token, otherInvoice.balanceDue, " ref-alpha "
    );
    assert.equal(stolen.status, 409);
    assert.equal(stolen.data.code, "PAYMENT_REFERENCE_TAKEN");

    // A replacement requires, and works with, a fresh reference.
    const replacement = await submitPayment(
        invoice._id, participant.token, 800, "REF-GAMMA"
    );
    assert.equal(replacement.status, 201, JSON.stringify(replacement.data));
});

test("verification is exact, idempotent and settles the invoice", async () => {
    await setClock(new Date("2027-01-02T09:00:00+05:00"));
    const participant = await makeUser();
    const { entry, invoice } = await register(await makeEvent(), participant);

    const submitted = await submitPayment(
        invoice._id, participant.token, 800, "VERIFY-1"
    );
    assert.equal(submitted.status, 201);
    const paymentId = submitted.data.payment.paymentId;

    // Tampered/partial amount cannot be verified.
    await Payment.updateOne({ _id: paymentId }, { $set: { amount: 799 } });
    const partial = await verifyPayment(paymentId);
    assert.equal(partial.status, 409);
    assert.equal(partial.data.code, "PAYMENT_AMOUNT_MISMATCH");
    await Payment.updateOne({ _id: paymentId }, { $set: { amount: 800 } });

    const verified = await verifyPayment(paymentId);
    assert.equal(verified.status, 200, JSON.stringify(verified.data));
    assert.equal(verified.data.payment.status, "Verified");
    assert.equal(verified.data.payment.balanceDue, 0);

    const settledInvoice = await Invoice.findById(invoice._id);
    assert.equal(settledInvoice.status, "Paid");
    assert.equal(settledInvoice.amountPaid, 800);
    assert.equal(settledInvoice.balanceDue, 0);

    const verifiedRetry = await verifyPayment(paymentId);
    assert.equal(verifiedRetry.status, 200);
    assert.equal(verifiedRetry.data.idempotentReplay, true);
    assert.equal((await Invoice.findById(invoice._id)).amountPaid, 800);
    assert.equal(
        await Notification.countDocuments({
            entry: entry._id,
            action: "PaymentVerified"
        }),
        1
    );
    assert.equal(
        await AuditLog.countDocuments({
            entity: paymentId,
            action: "PaymentVerified"
        }),
        1
    );

    const rejectAfterVerify = await rejectPayment(paymentId, "Too late");
    assert.equal(rejectAfterVerify.status, 409);
    assert.equal(rejectAfterVerify.data.code, "PAYMENT_ALREADY_REVIEWED");

    const paySettled = await submitPayment(
        invoice._id, participant.token, 800, "VERIFY-2"
    );
    assert.equal(paySettled.status, 409);
    assert.equal(paySettled.data.code, "INVOICE_SETTLED");

    // Identical original submission still replays its recorded outcome.
    const originalRetry = await submitPayment(
        invoice._id, participant.token, 800, "verify-1"
    );
    assert.equal(originalRetry.status, 200);
    assert.equal(originalRetry.data.payment.status, "Verified");
});

test("statement survives withdrawal and shows refund entitlement and installments", async () => {
    await setClock(new Date("2027-01-02T09:00:00+05:00"));
    const participant = await makeUser();
    const { entry, invoice } = await register(await makeEvent(), participant);

    const submitted = await submitPayment(
        invoice._id, participant.token, 800, "WITHDRAW-1"
    );
    const paymentId = submitted.data.payment.paymentId;
    assert.equal((await verifyPayment(paymentId)).status, 200);

    const withdrawn = await call(
        `/api/participant/registrations/${entry._id}/withdraw`,
        { method: "PUT", token: participant.token }
    );
    assert.equal(withdrawn.status, 200, JSON.stringify(withdrawn.data));

    let details = await call(
        `/api/participant/invoices/${invoice._id}`,
        { token: participant.token }
    );
    assert.equal(details.status, 200);
    // Original fields preserved, composed statement added.
    assert.equal(details.data.invoice.amountPaid, 800);
    assert.ok(Array.isArray(details.data.invoice.participants));
    assert.ok(details.data.invoice.paymentAuthorizedUser);
    const statement = details.data.statement;
    assert.equal(statement.entryStatus, "Withdrawn");
    assert.equal(statement.originalFee, 1000);
    assert.equal(statement.discountPercentage, 20);
    assert.equal(statement.discountAmount, 200);
    assert.equal(statement.charge, 800);
    assert.equal(statement.verifiedAmount, 800);
    assert.equal(statement.balanceDue, 0);
    assert.equal(statement.refundEntitlement, 720);
    assert.equal(statement.refundDue, 720);
    assert.equal(statement.isVoided, true);
    assert.equal(details.data.payments[0].status, "Verified");

    const list = await call("/api/participant/invoices", {
        token: participant.token
    });
    const listed = list.data.invoices.find(
        (item) => item._id === invoice._id.toString()
    );
    assert.ok(listed);
    assert.equal(listed.entryStatus, "Withdrawn");
    assert.equal(listed.statement.refundDue, 720);

    // New payments on the voided invoice are explicitly rejected.
    const payVoided = await submitPayment(
        invoice._id, participant.token, 800, "WITHDRAW-2"
    );
    assert.equal(payVoided.status, 409);
    assert.equal(payVoided.data.code, "INVOICE_VOIDED");

    // Simulate a Section 7 refund installment and check the statement.
    await Refund.create({
        event: invoice.event,
        invoice: invoice._id,
        entry: entry._id,
        payment: paymentId,
        participant: participant.user._id,
        amount: 200,
        transactionId: "REFUND-TXN-1",
        normalizedTransactionId: "refund-txn-1",
        reason: "VoluntaryWithdrawal",
        recordedBy: admin.user._id,
        recordedAt: new Date("2027-01-03T09:00:00+05:00")
    });
    await Invoice.updateOne(
        { _id: invoice._id },
        { $set: { refundPaid: 200, refundDue: 520 } }
    );

    details = await call(
        `/api/participant/invoices/${invoice._id}`,
        { token: participant.token }
    );
    assert.equal(details.data.statement.refundPaid, 200);
    assert.equal(details.data.statement.refundInstallmentsTotal, 200);
    assert.equal(details.data.statement.refundDue, 520);
    assert.equal(details.data.refundInstallments.length, 1);
    assert.equal(
        details.data.refundInstallments[0].transactionId,
        "REFUND-TXN-1"
    );
});

test("voided invoice payments cannot be verified or rejected", async () => {
    await setClock(new Date("2027-01-02T09:00:00+05:00"));
    const participant = await makeUser();
    const event = await makeEvent();
    const { entry, invoice } = await directInvoice(event, participant);

    const payment = await Payment.create({
        invoice: invoice._id,
        entry: entry._id,
        event: event._id,
        participant: participant.user._id,
        amount: invoice.balanceDue,
        reference: "VOIDED-INVOICE-1",
        normalizedReference: "voided-invoice-1",
        status: "Pending",
        submittedAt: new Date("2027-01-02T10:00:00+05:00")
    });

    await Invoice.updateOne(
        { _id: invoice._id },
        {
            $set: {
                status: "Voided",
                isVoided: true,
                balanceDue: 0,
                voidReason: "VoluntaryWithdrawal",
                voidedAt: new Date("2027-01-02T11:00:00+05:00")
            }
        }
    );

    const verified = await verifyPayment(payment._id);
    assert.equal(verified.status, 409);
    assert.equal(verified.data.code, "INVOICE_VOIDED");

    const rejected = await rejectPayment(payment._id, "No longer valid");
    assert.equal(rejected.status, 409);
    assert.equal(rejected.data.code, "INVOICE_VOIDED");

    assert.equal((await Payment.findById(payment._id)).status, "Pending");
});

test("simultaneous submissions respect one pending; identical race records one payment", async () => {
    await setClock(new Date("2027-01-02T09:00:00+05:00"));
    const participant = await makeUser();
    const { invoice } = await register(await makeEvent(), participant);

    const race = await Promise.all([
        submitPayment(invoice._id, participant.token, 800, "RACE-A"),
        submitPayment(invoice._id, participant.token, 800, "RACE-B")
    ]);
    assert.deepEqual(
        race.map((result) => result.status).sort(),
        [201, 409]
    );
    const loser = race.find((result) => result.status === 409);
    assert.equal(loser.data.code, "PAYMENT_ALREADY_PENDING");
    assert.equal(
        await Payment.countDocuments({
            invoice: invoice._id,
            status: "Pending"
        }),
        1
    );

    const identicalParticipant = await makeUser();
    const { invoice: identicalInvoice } =
        await register(await makeEvent(), identicalParticipant);
    const identicalRace = await Promise.all([
        submitPayment(
            identicalInvoice._id,
            identicalParticipant.token,
            800,
            "RACE-SAME"
        ),
        submitPayment(
            identicalInvoice._id,
            identicalParticipant.token,
            800,
            "race-same"
        )
    ]);
    assert.ok(identicalRace.every((result) =>
        [200, 201].includes(result.status)
    ), JSON.stringify(identicalRace));
    assert.equal(
        new Set(
            identicalRace.map((result) => result.data.payment.paymentId)
        ).size,
        1
    );
    assert.equal(
        await Payment.countDocuments({ invoice: identicalInvoice._id }),
        1
    );
});

test("simultaneous verify and reject produce exactly one decision", async () => {
    await setClock(new Date("2027-01-02T09:00:00+05:00"));
    const participant = await makeUser();
    const { entry, invoice } = await register(await makeEvent(), participant);
    const submitted = await submitPayment(
        invoice._id, participant.token, 800, "RACE-DECISION"
    );
    const paymentId = submitted.data.payment.paymentId;

    const race = await Promise.all([
        verifyPayment(paymentId),
        rejectPayment(paymentId, "Racing rejection")
    ]);
    assert.deepEqual(
        race.map((result) => result.status).sort(),
        [200, 409]
    );

    const payment = await Payment.findById(paymentId);
    assert.ok(["Verified", "Rejected"].includes(payment.status));

    const finalInvoice = await Invoice.findById(invoice._id);
    if (payment.status === "Verified") {
        assert.equal(finalInvoice.amountPaid, 800);
        assert.equal(finalInvoice.balanceDue, 0);
        assert.equal(finalInvoice.status, "Paid");
    } else {
        assert.equal(finalInvoice.amountPaid, 0);
        assert.equal(finalInvoice.balanceDue, 800);
    }

    assert.equal(
        await Notification.countDocuments({
            entry: entry._id,
            action: { $in: ["PaymentVerified", "PaymentRejected"] }
        }),
        1
    );
    assert.equal(
        await AuditLog.countDocuments({
            entity: paymentId,
            action: { $in: ["PaymentVerified", "PaymentRejected"] }
        }),
        1
    );
});

test("admin payment history, search and cancellation context", async () => {
    await setClock(new Date("2027-01-02T09:00:00+05:00"));
    const cancelledAt = new Date("2027-01-04T09:00:00+05:00");
    // Invoices are issued while the event is live; cancellation is
    // applied afterwards, matching the real cancellation flow.
    const event = await makeEvent();

    const verifiedUser = await makeUser();
    const verifiedDirect = await directInvoice(event, verifiedUser);
    const verifiedPayment = await Payment.create({
        invoice: verifiedDirect.invoice._id,
        entry: verifiedDirect.entry._id,
        event: event._id,
        participant: verifiedUser.user._id,
        amount: 800,
        reference: "CANCEL-VERIFIED",
        normalizedReference: "cancel-verified",
        status: "Verified",
        submittedAt: new Date("2027-01-02T10:00:00+05:00"),
        reviewedAt: new Date("2027-01-03T09:00:00+05:00"),
        reviewedBy: admin.user._id
    });

    const pendingUser = await makeUser();
    const pendingDirect = await directInvoice(event, pendingUser);
    const voidedPayment = await Payment.create({
        invoice: pendingDirect.invoice._id,
        entry: pendingDirect.entry._id,
        event: event._id,
        participant: pendingUser.user._id,
        amount: 800,
        reference: "CANCEL-PENDING",
        normalizedReference: "cancel-pending",
        status: "Voided",
        submittedAt: new Date("2027-01-02T10:00:00+05:00"),
        voidedAt: cancelledAt,
        voidedBy: admin.user._id,
        voidReason: "EventCancellation"
    });

    await Event.updateOne(
        { _id: event._id },
        { $set: { isCancelled: true, cancelledAt } }
    );

    const byReference = await call(
        "/api/admin/payments?reference=cancel-verified",
        { token: admin.token }
    );
    assert.equal(byReference.status, 200, JSON.stringify(byReference.data));
    assert.equal(byReference.data.count, 1);
    assert.equal(
        byReference.data.payments[0]._id,
        verifiedPayment._id.toString()
    );
    assert.equal(
        byReference.data.payments[0]
            .cancellationContext.verifiedBeforeCancellation,
        true
    );
    assert.equal(
        byReference.data.payments[0].cancellationContext.label,
        "Verified before cancellation"
    );

    const byEntry = await call(
        `/api/admin/payments?entryId=${pendingDirect.entry._id}`,
        { token: admin.token }
    );
    assert.equal(byEntry.data.count, 1);
    assert.equal(
        byEntry.data.payments[0]._id,
        voidedPayment._id.toString()
    );
    assert.equal(
        byEntry.data.payments[0]
            .cancellationContext.pendingAtCancellation,
        true
    );
    assert.equal(
        byEntry.data.payments[0].voidReason,
        "EventCancellation"
    );

    const searched = await call(
        `/api/admin/payments?status=Voided&q=${event.code}`,
        { token: admin.token }
    );
    assert.ok(searched.data.payments.some(
        (payment) => payment._id === voidedPayment._id.toString()
    ));

    const pendingQueue = await call("/api/admin/payments/pending", {
        token: admin.token
    });
    assert.equal(pendingQueue.status, 200);
    assert.ok(!pendingQueue.data.payments.some(
        (payment) => payment._id === voidedPayment._id.toString()
    ));

    const forbidden = await call("/api/admin/payments", {
        token: verifiedUser.token
    });
    assert.equal(forbidden.status, 403);

    // Participant statement also exposes the voiding fields.
    const statement = await call(
        `/api/participant/invoices/${pendingDirect.invoice._id}`,
        { token: pendingUser.token }
    );
    assert.equal(statement.status, 200);
    assert.equal(statement.data.payments[0].voidReason, "EventCancellation");
    assert.ok(statement.data.payments[0].voidedAt);
    assert.equal(
        statement.data.payments[0]
            .cancellationContext.pendingAtCancellation,
        true
    );
});

test("existing voided invoice is not revived for a confirmed entry", async () => {
    const participant = await makeUser();
    const event = await makeEvent();
    const { entry, invoice } = await directInvoice(event, participant);

    await Invoice.updateOne(
        { _id: invoice._id },
        { $set: { status: "Voided", isVoided: true, balanceDue: 0 } }
    );

    const session = await mongoose.startSession();
    try {
        await assert.rejects(
            session.withTransaction(async () => {
                await createInvoiceForConfirmedEntry(
                    entry, event, entry.confirmedAt, session
                );
            }),
            /voided/
        );
    } finally {
        await session.endSession();
    }
    assert.equal(await Invoice.countDocuments({ entry: entry._id }), 1);
});
