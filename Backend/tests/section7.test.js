import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";

process.env.JWT_SECRET = process.env.JWT_SECRET || "section7-test-secret";

const { createApp } = await import("../server.js");
const { default: Festival } = await import("../models/Festival.js");
const { default: User } = await import("../models/User.js");
const { default: Event } = await import("../models/Event.js");
const { default: Venue } = await import("../models/Venue.js");
const { default: EventRegistration } =
    await import("../models/EventRegistration.js");
const { default: TeamInvitation } =
    await import("../models/TeamInvitation.js");
const { default: Invoice } = await import("../models/Invoice.js");
const { default: Payment } = await import("../models/Payment.js");
const { default: Refund } = await import("../models/Refund.js");
const { default: Notification } = await import("../models/Notification.js");
const { default: AuditLog } = await import("../models/AuditLog.js");
const { default: EventCancellation } =
    await import("../models/EventCancellation.js");
const { default: createInvoiceForConfirmedEntry } =
    await import("../utils/createInvoiceForConfirmedEntry.js");

let replSet, server, base, admin, organizer;
let counter = 0;

const OPENING = new Date("2027-01-01T09:00:00+05:00");
const CLOSING = new Date("2027-01-11T09:00:00+05:00");
const EARLY = new Date("2027-01-02T09:00:00+05:00");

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
        name: `Section7 User ${counter}`,
        email: `section7-${counter}@test.local`,
        password: "test-password-hash",
        role,
        ...(role === "Participant" ? { university: "U", division } : {})
    });
    return { user, token: tokenFor(user) };
};

const makeEvent = async (overrides = {}) => {
    counter += 1;
    return Event.create({
        code: `S7E${String(counter).padStart(3, "0")}`,
        title: `Section7 Event ${counter}`,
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

const payAndVerify = async (invoice, participant, reference) => {
    const submitted = await call(
        `/api/participant/invoices/${invoice._id}/payments`,
        {
            method: "POST",
            token: participant.token,
            body: { amount: invoice.balanceDue, reference }
        }
    );
    assert.equal(submitted.status, 201, JSON.stringify(submitted.data));
    const paymentId = submitted.data.payment.paymentId || submitted.data.payment._id;
    const verified = await call(
        `/api/admin/payments/${paymentId}/verify`,
        { method: "PUT", token: admin.token }
    );
    assert.equal(verified.status, 200, JSON.stringify(verified.data));
    return Payment.findById(paymentId);
};

const directEntry = async (event, participant, overrides = {}) =>
    EventRegistration.create({
        event: event._id,
        entryType: "Individual",
        participant: participant.user._id,
        status: "Confirmed",
        submissionDivision: "B",
        submittedAt: OPENING,
        confirmedAt: EARLY,
        ...overrides
    });

const directInvoice = async (event, participant, entryOverrides = {}) => {
    const entry = await directEntry(event, participant, entryOverrides);
    const session = await mongoose.startSession();
    let invoice;
    try {
        await session.withTransaction(async () => {
            invoice = await createInvoiceForConfirmedEntry(
                entry, event, entry.confirmedAt, session);
        });
    } finally {
        await session.endSession();
    }
    return { entry, invoice };
};

const directPayment = async (invoice, participant, overrides = {}) =>
    Payment.create({
        invoice: invoice._id,
        entry: invoice.entry,
        event: invoice.event,
        participant: participant.user._id,
        amount: invoice.amountDue,
        reference: `REF-${++counter}`,
        normalizedReference: `ref-${counter}`,
        status: "Verified",
        submittedAt: EARLY,
        reviewedAt: EARLY,
        reviewedBy: admin.user._id,
        ...overrides
    });

before(async () => {
    replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: "wiredTiger" }
    });
    await mongoose.connect(replSet.getUri("techfest-test7"));

    admin = await makeUser("Admin");
    organizer = await makeUser("Organizer");

    await Festival.create({
        name: "University Technology Festival",
        startDate: new Date("2027-01-10T00:00:00+05:00"),
        endDate: new Date("2027-01-12T23:59:59+05:00"),
        festivalClock: EARLY,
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

test("voluntary withdrawal: 90% halves-up, void balance/pending, statement retained, idempotent repeat, later registration new statement", async () => {
    await setClock(EARLY);
    const participant = await makeUser();
    const event = await makeEvent();
    const { entry, invoice } = await register(event, participant);
    assert.equal(invoice.amountDue, 800); // 20% early discount
    await payAndVerify(invoice, participant, "S7-VOL-1");

    const withdrawn = await call(
        `/api/participant/registrations/${entry._id}/withdraw`,
        { method: "PUT", token: participant.token }
    );
    assert.equal(withdrawn.status, 200, JSON.stringify(withdrawn.data));
    assert.equal(withdrawn.data.registration.refund.refundPercentage, 90);
    assert.equal(withdrawn.data.registration.refund.refundEntitlement, 720);
    assert.equal(withdrawn.data.registration.refund.refundDue, 720);

    const storedInvoice = await Invoice.findById(invoice._id);
    assert.equal(storedInvoice.status, "Voided");
    assert.equal(storedInvoice.balanceDue, 0);

    // Statement retained after withdrawal.
    const statements = await call("/api/participant/invoices", {
        token: participant.token
    });
    assert.equal(statements.status, 200);
    assert.ok(statements.data.invoices.some(
        (item) => item._id.toString() === invoice._id.toString()));

    // Identical repeat: recorded outcome, no repeated effects.
    const notifBefore = await Notification.countDocuments({
        entry: entry._id, action: "EntryWithdrawn"
    });
    const auditBefore = await AuditLog.countDocuments({
        entity: entry._id, action: "ParticipantWithdrawal"
    });
    const repeat = await call(
        `/api/participant/registrations/${entry._id}/withdraw`,
        { method: "PUT", token: participant.token }
    );
    assert.equal(repeat.status, 200);
    assert.equal(repeat.data.idempotentReplay, true);
    assert.equal(repeat.data.registration.refund.refundDue, 720);
    assert.equal(await Notification.countDocuments({
        entry: entry._id, action: "EntryWithdrawn"
    }), notifBefore);
    assert.equal(await AuditLog.countDocuments({
        entity: entry._id, action: "ParticipantWithdrawal"
    }), auditBefore);

    // Later registration gets its own entry and statement.
    const again = await register(event, participant);
    assert.notEqual(again.entry._id.toString(), entry._id.toString());
    assert.ok(again.invoice);
    assert.notEqual(again.invoice._id.toString(), invoice._id.toString());

    // Pending submission is voided; rejected/pending money is not
    // refundable. Halves-up: verified 5 -> 4.5 -> 5.
    const pendingUser = await makeUser();
    const pendingEvent = await makeEvent();
    const pendingReg = await register(pendingEvent, pendingUser);
    const submitted = await call(
        `/api/participant/invoices/${pendingReg.invoice._id}/payments`,
        {
            method: "POST",
            token: pendingUser.token,
            body: { amount: 800, reference: "S7-PENDING-1" }
        }
    );
    assert.equal(submitted.status, 201);
    const pendingWithdraw = await call(
        `/api/participant/registrations/${pendingReg.entry._id}/withdraw`,
        { method: "PUT", token: pendingUser.token }
    );
    assert.equal(pendingWithdraw.status, 200);
    assert.equal(pendingWithdraw.data.registration.refund.refundEntitlement, 0);
    assert.equal(pendingWithdraw.data.registration.refund.voidedPayments, 1);
    const voidedPayment = await Payment.findOne({
        normalizedReference: "s7-pending-1"
    });
    assert.equal(voidedPayment.status, "Voided");

    const halfUser = await makeUser();
    const halfEvent = await makeEvent({ fee: 5 });
    const half = await directInvoice(halfEvent, halfUser);
    // Force a verified total of exactly 5 regardless of discount.
    await Invoice.updateOne(
        { _id: half.invoice._id },
        { $set: { amountDue: 5, amountPaid: 5, balanceDue: 0, status: "Paid" } }
    );
    await directPayment(half.invoice, halfUser, { amount: 5 });
    const halfWithdraw = await call(
        `/api/participant/registrations/${half.entry._id}/withdraw`,
        { method: "PUT", token: halfUser.token }
    );
    assert.equal(halfWithdraw.status, 200, JSON.stringify(halfWithdraw.data));
    assert.equal(halfWithdraw.data.registration.refund.refundEntitlement, 5);
});

test("organizer withdrawal: 100%, reason, entitlement notification, identical retry, different operation conflicts", async () => {
    await setClock(EARLY);
    const participant = await makeUser();
    const event = await makeEvent();
    const { entry, invoice } = await register(event, participant);
    await payAndVerify(invoice, participant, "S7-ORG-1");

    const withdrawn = await call(
        `/api/organizer/events/${event._id}/entries/${entry._id}/withdraw`,
        {
            method: "PUT",
            token: organizer.token,
            body: { reason: "Duplicate entry confirmed in error" }
        }
    );
    assert.equal(withdrawn.status, 200, JSON.stringify(withdrawn.data));
    assert.equal(withdrawn.data.refund.refundPercentage, 100);
    assert.equal(withdrawn.data.refund.refundEntitlement, 800);
    assert.equal(withdrawn.data.refund.refundDue, 800);
    assert.equal(await Notification.countDocuments({
        entry: entry._id, action: "RefundEntitlementUpdated"
    }), 1);

    const repeat = await call(
        `/api/organizer/events/${event._id}/entries/${entry._id}/withdraw`,
        {
            method: "PUT",
            token: organizer.token,
            body: { reason: "Duplicate entry confirmed in error" }
        }
    );
    assert.equal(repeat.status, 200);
    assert.equal(repeat.data.idempotentReplay, true);
    assert.equal(await Notification.countDocuments({
        entry: entry._id, action: "RefundEntitlementUpdated"
    }), 1);
    assert.equal(await AuditLog.countDocuments({
        entity: entry._id, action: "OrganizerWithdrawal"
    }), 1);

    const different = await call(
        `/api/organizer/events/${event._id}/entries/${entry._id}/withdraw`,
        {
            method: "PUT",
            token: organizer.token,
            body: { reason: "A completely different reason" }
        }
    );
    assert.equal(different.status, 409);
});

test("waiting withdrawal has no refund; confirmed withdrawal promotes waiting claim with System audit", async () => {
    await setClock(EARLY);
    const holder = await makeUser();
    const waiter = await makeUser();
    const event = await makeEvent({ capacity: 1 });
    const holderReg = await register(event, holder);
    const waiterReg = await register(event, waiter);
    assert.equal(waiterReg.entry.status, "Waiting");

    const withdrawn = await call(
        `/api/participant/registrations/${holderReg.entry._id}/withdraw`,
        { method: "PUT", token: holder.token }
    );
    assert.equal(withdrawn.status, 200);
    assert.equal(withdrawn.data.registration.promotedCount, 1);
    const promoted = await EventRegistration.findById(waiterReg.entry._id);
    assert.equal(promoted.status, "Confirmed");
    assert.ok(await Invoice.findOne({ entry: promoted._id }));
    const systemAudit = await AuditLog.findOne({
        entity: promoted._id, action: "EntryPromotedBySettlement"
    });
    assert.ok(systemAudit);
    assert.equal(systemAudit.actorType, "System");

    // Waiting entry withdrawal: no invoice, no refund.
    const holder2 = await makeUser();
    const waiter2 = await makeUser();
    const event2 = await makeEvent({ capacity: 1 });
    await register(event2, holder2);
    const waiter2Reg = await register(event2, waiter2);
    const waitingWithdraw = await call(
        `/api/participant/registrations/${waiter2Reg.entry._id}/withdraw`,
        { method: "PUT", token: waiter2.token }
    );
    assert.equal(waitingWithdraw.status, 200);
    assert.equal(waitingWithdraw.data.registration.refund.invoiceId, null);
    assert.equal(waitingWithdraw.data.registration.refund.refundEntitlement, 0);
});

test("cancellation: all effects, previously withdrawn upgraded to 100% minus paid, public record, settlement elsewhere, reopen rejected, repeat idempotent", async () => {
    await setClock(EARLY);
    const venue = await Venue.create({
        code: `S7V${++counter}`, name: "Section7 Hall", capacity: 200
    });
    const judge = await makeUser("Judge");
    const sessionStart = new Date("2027-01-10T09:00:00+05:00");
    const sessionEnd = new Date("2027-01-10T10:30:00+05:00");
    const event = await makeEvent({
        format: "Competition",
        capacity: 10,
        isScheduled: true,
        festivalDay: 1,
        venue: venue._id,
        sessionStart,
        sessionEnd,
        assignedJudges: [judge.user._id]
    });

    // Other event with a vacancy the affected participant is queued
    // for but blocked from by the overlapping cancelled session.
    const otherEvent = await makeEvent({
        capacity: 2,
        isScheduled: true,
        festivalDay: 1,
        venue: venue._id,
        sessionStart,
        sessionEnd
    });

    const verifiedUser = await makeUser();
    const verified = await directInvoice(event, verifiedUser);
    await Invoice.updateOne(
        { _id: verified.invoice._id },
        { $set: { amountPaid: 800, balanceDue: 0, status: "Paid" } }
    );
    await directPayment(verified.invoice, verifiedUser, {
        amount: 800, reference: "S7-CANCEL-VERIFIED",
        normalizedReference: "s7-cancel-verified"
    });
    // Queued elsewhere, blocked by overlap.
    await directEntry(otherEvent, verifiedUser, {
        status: "Waiting", confirmedAt: null
    });
    const otherHolder = await makeUser();
    await directEntry(otherEvent, otherHolder);

    const pendingUser = await makeUser();
    const pending = await directInvoice(event, pendingUser);
    await directPayment(pending.invoice, pendingUser, {
        amount: 800, status: "Pending", reviewedAt: null,
        reviewedBy: null, reference: "S7-CANCEL-PENDING",
        normalizedReference: "s7-cancel-pending"
    });

    const waitingUser = await makeUser();
    const waiting = await directEntry(event, waitingUser, {
        status: "Waiting", confirmedAt: null
    });

    // Previously withdrawn: 90% entitlement 720, 200 already refunded.
    const withdrawnUser = await makeUser();
    const previously = await directInvoice(event, withdrawnUser);
    await EventRegistration.updateOne(
        { _id: previously.entry._id },
        { $set: { status: "Withdrawn", withdrawnAt: EARLY, withdrawalType: "Voluntary" } }
    );
    await Invoice.updateOne(
        { _id: previously.invoice._id },
        {
            $set: {
                status: "Voided", isVoided: true, balanceDue: 0,
                amountPaid: 800, refundPercentage: 90,
                refundEntitlement: 720, refundPaid: 999, refundDue: 0,
                voidReason: "VoluntaryWithdrawal", voidedAt: EARLY
            }
        }
    );
    await directPayment(previously.invoice, withdrawnUser, {
        amount: 800, reference: "S7-CANCEL-PREV",
        normalizedReference: "s7-cancel-prev"
    });
    await Refund.create({
        event: event._id,
        invoice: previously.invoice._id,
        entry: previously.entry._id,
        participant: withdrawnUser.user._id,
        amount: 200,
        transactionId: "S7-PREV-REFUND",
        normalizedTransactionId: "s7-prev-refund",
        reason: "VoluntaryWithdrawal",
        recordedBy: admin.user._id,
        recordedAt: EARLY
    });

    // Pending invitation on a draft team.
    const captain = await makeUser();
    const invitee = await makeUser();
    const draftTeam = await directEntry(event, captain, {
        entryType: "Team", teamName: "Cancel Team", status: "Draft",
        captain: captain.user._id, confirmedAt: null,
        members: [{ participant: captain.user._id, division: "B" }]
    });
    const invitation = await TeamInvitation.create({
        event: event._id,
        team: draftTeam._id,
        eventCode: event.code,
        teamName: "Cancel Team",
        sender: captain.user._id,
        recipient: invitee.user._id,
        recipientEmail: invitee.user.email,
        sentAt: EARLY,
        status: "Pending"
    });

    const cancelled = await call(`/api/admin/events/${event._id}/cancel`, {
        method: "POST",
        token: admin.token,
        body: { reason: "Venue unavailable for the festival" }
    });
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.data));
    assert.equal(cancelled.data.cancellation.alreadyCancelled, false);
    assert.equal(cancelled.data.cancellation.notifiedOrganizer, true);
    assert.equal(cancelled.data.cancellation.notifiedJudges.length, 1);

    const storedEvent = await Event.findById(event._id);
    assert.equal(storedEvent.isCancelled, true);
    assert.equal(storedEvent.isScheduled, false);
    assert.equal(storedEvent.venue, null);
    assert.deepEqual(storedEvent.assignedJudges, []);

    for (const entry of [verified.entry, pending.entry, waiting, draftTeam]) {
        const stored = await EventRegistration.findById(entry._id);
        assert.equal(stored.status, "Withdrawn", entry._id.toString());
        assert.equal(stored.withdrawalType, "EventCancellation");
    }
    assert.equal(
        (await TeamInvitation.findById(invitation._id)).status, "Expired");

    const verifiedInvoice = await Invoice.findById(verified.invoice._id);
    assert.equal(verifiedInvoice.refundPercentage, 100);
    assert.equal(verifiedInvoice.refundEntitlement, 800);
    assert.equal(verifiedInvoice.refundDue, 800);
    assert.equal(verifiedInvoice.balanceDue, 0);

    const pendingInvoice = await Invoice.findById(pending.invoice._id);
    assert.equal(pendingInvoice.refundEntitlement, 0);
    assert.equal(pendingInvoice.balanceDue, 0);
    assert.equal(
        (await Payment.findOne({ normalizedReference: "s7-cancel-pending" })).status,
        "Voided"
    );

    // Stored refundPaid was deliberately drifted (999); records win.
    const previouslyInvoice = await Invoice.findById(previously.invoice._id);
    assert.equal(previouslyInvoice.refundEntitlement, 800);
    assert.equal(previouslyInvoice.refundPaid, 200);
    assert.equal(previouslyInvoice.refundDue, 600);

    // Settlement elsewhere promoted the freed participant; nobody was
    // admitted to the cancelled event.
    const promotedElsewhere = await EventRegistration.findOne({
        event: otherEvent._id, participant: verifiedUser.user._id
    });
    assert.equal(promotedElsewhere.status, "Confirmed");
    assert.equal(await EventRegistration.countDocuments({
        event: event._id, status: { $in: ["Confirmed", "Waiting", "Draft"] }
    }), 0);

    // Organizer, judge, entrants and invitee notified exactly once.
    for (const recipient of [
        organizer.user._id, judge.user._id, verifiedUser.user._id,
        pendingUser.user._id, waitingUser.user._id,
        withdrawnUser.user._id, invitee.user._id
    ]) {
        assert.equal(await Notification.countDocuments({
            recipient, event: event._id, action: "EventCancelled"
        }), 1, recipient.toString());
    }

    // Public cancellation record.
    const publicRecord = await call(`/api/events/${event._id}/cancellation`);
    assert.equal(publicRecord.status, 200, JSON.stringify(publicRecord.data));

    // Verified-before vs pending-at cancellation distinguishable.
    const history = await call(
        `/api/admin/payments?eventId=${event._id}`, { token: admin.token });
    assert.equal(history.status, 200);
    const verifiedPayment = history.data.payments.find(
        (payment) => payment.reference === "S7-CANCEL-VERIFIED");
    const pendingPayment = history.data.payments.find(
        (payment) => payment.reference === "S7-CANCEL-PENDING");
    assert.equal(
        verifiedPayment.cancellationContext.verifiedBeforeCancellation, true);
    assert.equal(
        pendingPayment.cancellationContext.pendingAtCancellation, true);

    // Repeat cancellation: no repeated effects.
    const notifCount = await Notification.countDocuments({
        event: event._id, action: "EventCancelled"
    });
    const repeat = await call(`/api/admin/events/${event._id}/cancel`, {
        method: "POST",
        token: admin.token,
        body: { reason: "Venue unavailable for the festival" }
    });
    assert.equal(repeat.status, 200);
    assert.equal(repeat.data.cancellation.alreadyCancelled, true);
    assert.equal(await Notification.countDocuments({
        event: event._id, action: "EventCancelled"
    }), notifCount);
    assert.equal(await EventCancellation.countDocuments({
        event: event._id
    }), 1);

    // Reopen attempts all rejected.
    const newcomer = await makeUser();
    assert.notEqual((await call("/api/participant/registrations", {
        method: "POST", token: newcomer.token,
        body: { eventId: event._id }
    })).status, 201);
    assert.notEqual((await call(
        `/api/organizer/events/${event._id}/publish`,
        { method: "PUT", token: organizer.token })).status, 200);
    assert.notEqual((await call(
        `/api/organizer/events/${event._id}`,
        {
            method: "PUT", token: organizer.token,
            body: { title: "Reopened Event" }
        })).status, 200);
    assert.notEqual((await call(
        `/api/organizer/events/${event._id}/schedule`,
        {
            method: "PUT", token: organizer.token,
            body: {
                festivalDay: 1, venueId: venue._id,
                startTime: "09:00", endTime: "10:30",
                expectedScheduleVersion: storedEvent.scheduleVersion,
                judgeIds: [judge.user._id]
            }
        })).status, 200);
    assert.notEqual((await call(
        `/api/participant/invoices/${pending.invoice._id}/payments`,
        {
            method: "POST", token: pendingUser.token,
            body: { amount: 800, reference: "S7-AFTER-CANCEL" }
        })).status, 201);
    const voidedPending = await Payment.findOne({
        normalizedReference: "s7-cancel-pending"
    });
    assert.notEqual((await call(
        `/api/admin/payments/${voidedPending._id}/verify`,
        { method: "PUT", token: admin.token })).status, 200);
    assert.equal((await call(`/api/admin/events/${event._id}`, {
        method: "DELETE", token: admin.token
    })).status, 409);
});

test("draft cannot be cancelled but can be deleted; published cannot be deleted; attendance-open cannot be cancelled or withdrawn", async () => {
    await setClock(EARLY);
    const draft = await makeEvent({ isPublished: false });
    assert.equal((await call(`/api/admin/events/${draft._id}/cancel`, {
        method: "POST", token: admin.token,
        body: { reason: "Trying to cancel a draft" }
    })).status, 400);
    assert.equal((await call(`/api/admin/events/${draft._id}`, {
        method: "DELETE", token: admin.token
    })).status, 200);
    assert.equal(await Event.findById(draft._id), null);

    const published = await makeEvent();
    assert.equal((await call(`/api/admin/events/${published._id}`, {
        method: "DELETE", token: admin.token
    })).status, 409);
    assert.ok(await Event.findById(published._id));

    // Attendance-open event: schedule + register, close registration,
    // open attendance, then cancellation/withdrawal must fail.
    const venue = await Venue.create({
        code: `S7V${++counter}`, name: "Attendance Hall", capacity: 200
    });
    const participant = await makeUser();
    const event = await makeEvent({
        isScheduled: true,
        festivalDay: 1,
        venue: venue._id,
        sessionStart: new Date("2027-01-10T09:00:00+05:00"),
        sessionEnd: new Date("2027-01-10T10:30:00+05:00")
    });
    const { entry } = await register(event, participant);
    await setClock(new Date(CLOSING.getTime() + 1000));
    const opened = await call(
        `/api/organizer/events/${event._id}/attendance/open`,
        { method: "POST", token: organizer.token });
    assert.equal(opened.status, 201, JSON.stringify(opened.data));
    assert.equal((await call(`/api/admin/events/${event._id}/cancel`, {
        method: "POST", token: admin.token,
        body: { reason: "Too late to cancel this" }
    })).status, 409);
    assert.notEqual((await call(
        `/api/participant/registrations/${entry._id}/withdraw`,
        { method: "PUT", token: participant.token })).status, 200);
    await setClock(EARLY);
});

test("refund installments: partial, idempotent retry, reuse rejected, cross-operation IDs, caps, simultaneous cap, admin list", async () => {
    await setClock(EARLY);
    const participant = await makeUser();
    const event = await makeEvent();
    const { entry, invoice } = await register(event, participant);
    await payAndVerify(invoice, participant, "S7-INST-PAY");
    await call(
        `/api/organizer/events/${event._id}/entries/${entry._id}/withdraw`,
        {
            method: "PUT", token: organizer.token,
            body: { reason: "Organizer withdrawal for refunds" }
        }
    );

    const first = await call(`/api/admin/invoices/${invoice._id}/refunds`, {
        method: "POST", token: admin.token,
        body: { amount: 300, transactionId: "S7-TXN-1" }
    });
    assert.equal(first.status, 201, JSON.stringify(first.data));
    assert.equal(first.data.refund.refundPaid, 300);
    assert.equal(first.data.refund.refundDue, 500);

    // Identical retry (trim/case-insensitive) returns recorded outcome.
    const retry = await call(`/api/admin/invoices/${invoice._id}/refunds`, {
        method: "POST", token: admin.token,
        body: { amount: 300, transactionId: " s7-txn-1 " }
    });
    assert.equal(retry.status, 200);
    assert.equal(retry.data.idempotentReplay, true);
    assert.equal(await Refund.countDocuments({
        normalizedTransactionId: "s7-txn-1"
    }), 1);
    assert.equal(await Notification.countDocuments({
        entry: entry._id, action: "RefundRecorded"
    }), 1);

    // Same ID, different amount / different invoice: rejected.
    assert.equal((await call(`/api/admin/invoices/${invoice._id}/refunds`, {
        method: "POST", token: admin.token,
        body: { amount: 301, transactionId: "S7-TXN-1" }
    })).status, 409);

    // Payment reference cannot be reused as refund transaction ID.
    assert.equal((await call(`/api/admin/invoices/${invoice._id}/refunds`, {
        method: "POST", token: admin.token,
        body: { amount: 100, transactionId: "s7-inst-pay" }
    })).status, 409);

    // Refund transaction ID cannot be reused as a payment reference.
    const otherUser = await makeUser();
    const otherEvent = await makeEvent();
    const other = await register(otherEvent, otherUser);
    assert.equal((await call(
        `/api/participant/invoices/${other.invoice._id}/payments`,
        {
            method: "POST", token: otherUser.token,
            body: { amount: 800, reference: "S7-TXN-1" }
        })).status, 409);

    // Over-cap rejected.
    assert.equal((await call(`/api/admin/invoices/${invoice._id}/refunds`, {
        method: "POST", token: admin.token,
        body: { amount: 501, transactionId: "S7-TXN-OVER" }
    })).status, 409);

    // Simultaneous installments cannot exceed the remaining 500.
    const [a, b] = await Promise.all([
        call(`/api/admin/invoices/${invoice._id}/refunds`, {
            method: "POST", token: admin.token,
            body: { amount: 500, transactionId: "S7-TXN-A" }
        }),
        call(`/api/admin/invoices/${invoice._id}/refunds`, {
            method: "POST", token: admin.token,
            body: { amount: 500, transactionId: "S7-TXN-B" }
        })
    ]);
    assert.deepEqual([a.status, b.status].sort(), [201, 409]);
    const stored = await Invoice.findById(invoice._id);
    assert.equal(stored.refundPaid, 800);
    assert.equal(stored.refundDue, 0);

    // Admin refunds workspace lists entitlement/paid/due + history.
    const list = await call(
        `/api/admin/refunds?invoiceId=${invoice._id}`,
        { token: admin.token });
    assert.equal(list.status, 200, JSON.stringify(list.data));
    assert.equal(list.data.invoices.length, 1);
    assert.equal(list.data.invoices[0].refundEntitlement, 800);
    assert.equal(list.data.invoices[0].refundPaid, 800);
    assert.equal(list.data.invoices[0].refundDue, 0);
    assert.equal(list.data.invoices[0].refundInstallments.length, 2);
    assert.equal(list.data.totals.refundDue, 0);
});

test("races: cancel vs withdraw and cancel vs verify leave one consistent outcome; simultaneous withdrawals one audit", async () => {
    await setClock(EARLY);

    // Cancel vs participant withdrawal.
    const p1 = await makeUser();
    const event1 = await makeEvent();
    const reg1 = await register(event1, p1);
    await payAndVerify(reg1.invoice, p1, "S7-RACE-1");
    const [cancelResult, withdrawResult] = await Promise.all([
        call(`/api/admin/events/${event1._id}/cancel`, {
            method: "POST", token: admin.token,
            body: { reason: "Race cancellation reason" }
        }),
        call(`/api/participant/registrations/${reg1.entry._id}/withdraw`, {
            method: "PUT", token: p1.token
        })
    ]);
    assert.equal(cancelResult.status, 200, JSON.stringify(cancelResult.data));
    assert.ok([200, 400, 409].includes(withdrawResult.status));
    const invoice1 = await Invoice.findById(reg1.invoice._id);
    assert.equal(invoice1.refundEntitlement, 800); // cancellation wins to 100%
    assert.equal(await EventCancellation.countDocuments({
        event: event1._id
    }), 1);
    assert.equal(await Notification.countDocuments({
        recipient: p1.user._id, event: event1._id, action: "EventCancelled"
    }), 1);

    // Cancel vs verify: payment is either verified (then refundable)
    // or voided by cancellation (then not refundable) — never both.
    const p2 = await makeUser();
    const event2 = await makeEvent();
    const reg2 = await register(event2, p2);
    const submitted = await call(
        `/api/participant/invoices/${reg2.invoice._id}/payments`,
        {
            method: "POST", token: p2.token,
            body: { amount: 800, reference: "S7-RACE-2" }
        }
    );
    assert.equal(submitted.status, 201);
    const paymentId = submitted.data.payment.paymentId || submitted.data.payment._id;
    await Promise.all([
        call(`/api/admin/events/${event2._id}/cancel`, {
            method: "POST", token: admin.token,
            body: { reason: "Race cancellation two" }
        }),
        call(`/api/admin/payments/${paymentId}/verify`, {
            method: "PUT", token: admin.token
        })
    ]);
    const payment2 = await Payment.findById(paymentId);
    const invoice2 = await Invoice.findById(reg2.invoice._id);
    if (payment2.status === "Verified") {
        assert.equal(invoice2.refundEntitlement, 800);
    } else {
        assert.equal(payment2.status, "Voided");
        assert.equal(invoice2.refundEntitlement, 0);
    }

    // Simultaneous participant + organizer withdrawal: one operation.
    const p3 = await makeUser();
    const event3 = await makeEvent();
    const reg3 = await register(event3, p3);
    await payAndVerify(reg3.invoice, p3, "S7-RACE-3");
    await Promise.all([
        call(`/api/participant/registrations/${reg3.entry._id}/withdraw`, {
            method: "PUT", token: p3.token
        }),
        call(
            `/api/organizer/events/${event3._id}/entries/${reg3.entry._id}/withdraw`,
            {
                method: "PUT", token: organizer.token,
                body: { reason: "Simultaneous organizer withdrawal" }
            }
        )
    ]);
    const entry3 = await EventRegistration.findById(reg3.entry._id);
    assert.equal(entry3.status, "Withdrawn");
    const withdrawalAudits = await AuditLog.countDocuments({
        entity: reg3.entry._id,
        action: { $in: ["ParticipantWithdrawal", "OrganizerWithdrawal"] }
    });
    assert.equal(withdrawalAudits, 1);
    const invoice3 = await Invoice.findById(reg3.invoice._id);
    assert.ok([720, 800].includes(invoice3.refundEntitlement));
});

test("inconsistent cancelled state cannot accept/verify payments or edit attendance; orphan pending payment voided on cancel", async () => {
    await setClock(EARLY);
    const participant = await makeUser();
    const event = await makeEvent();
    const { entry, invoice } = await register(event, participant);
    const pending = await directPayment(invoice, participant, {
        status: "Pending", reviewedAt: null, reviewedBy: null
    });
    // Simulate legacy/inconsistent state: cancelled event, invoice never
    // voided, entry still confirmed, payment still pending.
    await Event.updateOne({ _id: event._id }, {
        $set: { isCancelled: true, cancelledAt: EARLY }
    });

    const verify = await call(`/api/admin/payments/${pending._id}/verify`, {
        method: "PUT", token: admin.token
    });
    assert.equal(verify.status, 409);
    assert.equal(verify.data.code, "EVENT_CANCELLED");
    const reject = await call(`/api/admin/payments/${pending._id}/reject`, {
        method: "PUT", token: admin.token,
        body: { reason: "Should not be reviewable" }
    });
    assert.equal(reject.status, 409);
    assert.equal(reject.data.code, "EVENT_CANCELLED");
    const submit = await call(
        `/api/participant/invoices/${invoice._id}/payments`, {
            method: "POST", token: participant.token,
            body: { amount: invoice.balanceDue, reference: "S7-CANCELLED-SUBMIT" }
        });
    assert.equal(submit.status, 409);
    assert.equal(submit.data.code, "EVENT_CANCELLED");
    assert.equal((await Payment.findById(pending._id)).status, "Pending");

    // Non-actionable pending payments are excluded from the review queue.
    const queue = await call("/api/admin/payments/pending", {
        token: admin.token
    });
    assert.equal(queue.status, 200);
    assert.ok(!queue.data.payments.some(
        (payment) => String(payment._id) === String(pending._id)));

    // Orphan pending payment (event matches, invoice belongs elsewhere)
    // is voided by a real cancellation.
    const p2 = await makeUser();
    const event2 = await makeEvent();
    const reg2 = await register(event2, p2);
    const orphanOwner = await makeUser();
    const orphanEvent = await makeEvent();
    const orphanRegistration = await register(orphanEvent, orphanOwner);
    const orphan = await Payment.create({
        invoice: orphanRegistration.invoice._id,
        entry: reg2.entry._id,
        event: event2._id,
        participant: p2.user._id,
        amount: 100,
        reference: "S7-ORPHAN-PENDING",
        normalizedReference: "s7-orphan-pending",
        status: "Pending",
        submittedAt: EARLY
    });
    const cancelled = await call(`/api/admin/events/${event2._id}/cancel`, {
        method: "POST", token: admin.token,
        body: { reason: "Cancelling with orphan payment" }
    });
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.data));
    const orphanAfter = await Payment.findById(orphan._id);
    assert.equal(orphanAfter.status, "Voided");
    assert.equal(orphanAfter.voidReason, "EventCancellation");

    // Attendance update on a (seeded) cancelled event is rejected.
    const venue = await Venue.create({
        code: `S7V${++counter}`, name: "Guard Hall", capacity: 200
    });
    const p3 = await makeUser();
    const event3 = await makeEvent({
        isScheduled: true,
        festivalDay: 1,
        venue: venue._id,
        sessionStart: new Date("2027-01-10T09:00:00+05:00"),
        sessionEnd: new Date("2027-01-10T10:30:00+05:00")
    });
    const reg3 = await register(event3, p3);
    await setClock(new Date(CLOSING.getTime() + 1000));
    const opened = await call(
        `/api/organizer/events/${event3._id}/attendance/open`,
        { method: "POST", token: organizer.token });
    assert.equal(opened.status, 201, JSON.stringify(opened.data));
    await Event.updateOne({ _id: event3._id }, {
        $set: { isCancelled: true, cancelledAt: EARLY }
    });
    const update = await call(
        `/api/organizer/events/${event3._id}/attendance`, {
            method: "PUT", token: organizer.token,
            body: {
                expectedAttendanceVersion: 0,
                updates: [{
                    registrationId: String(reg3.entry._id),
                    participantId: String(p3.user._id),
                    status: "Absent"
                }]
            }
        });
    assert.equal(update.status, 409, JSON.stringify(update.data));
    await setClock(EARLY);
});
