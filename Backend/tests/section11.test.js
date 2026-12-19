import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";

process.env.JWT_SECRET = "section11-test-secret";

const { createApp } = await import("../server.js");
const { default: Festival } = await import("../models/Festival.js");
const { default: User } = await import("../models/User.js");
const { default: Event } = await import("../models/Event.js");
const { default: Venue } = await import("../models/Venue.js");
const { default: EventRegistration } =
    await import("../models/EventRegistration.js");
const { default: Invoice } = await import("../models/Invoice.js");
const { default: Payment } = await import("../models/Payment.js");
const { default: Refund } = await import("../models/Refund.js");
const { default: AuditLog } = await import("../models/AuditLog.js");

let replSet, server, base, admin, organizer, organizer2;
let counter = 0;

const OPENING = new Date("2027-01-01T09:00:00+05:00");
const CLOSING = new Date("2027-01-05T09:00:00+05:00");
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
const makeUser = async (role = "Participant") => {
    counter += 1;
    const user = await User.create({
        name: `Section11 User ${counter}`,
        email: `section11-${counter}@test.local`,
        password: "hashed-test-password",
        role,
        ...(role === "Participant"
            ? { university: "U", division: "B" }
            : {})
    });
    return { user, token: tokenFor(user) };
};
const makeEvent = async (owner = organizer, overrides = {}) => {
    counter += 1;
    return Event.create({
        code: `S11E${String(counter).padStart(3, "0")}`,
        title: `Section11 Event ${counter}`,
        description: "Test event",
        format: "Workshop",
        capacity: 10,
        fee: 1000,
        openingTime: OPENING,
        closingTime: CLOSING,
        organizer: owner.user._id,
        isPublished: true,
        ...overrides
    });
};
const makeEntryInvoice = async (event, participant, {
    status = "Confirmed",
    amountDue = 800,
    refundEntitlement = 0,
    invoiceStatus = "Paid",
    isVoided = false
} = {}) => {
    const entry = await EventRegistration.create({
        event: event._id,
        entryType: "Individual",
        participant: participant.user._id,
        submissionDivision: "B",
        submittedAt: OPENING,
        confirmedAt: EARLY,
        status
    });
    const invoice = await Invoice.create({
        entry: entry._id,
        event: event._id,
        eventCode: event.code,
        eventTitle: event.title,
        entryType: "Individual",
        participants: [participant.user._id],
        paymentAuthorizedUser: participant.user._id,
        originalFee: 1000,
        discountPercentage: 20,
        discountAmount: 200,
        amountDue,
        amountPaid: invoiceStatus === "Paid" ? amountDue : 0,
        balanceDue: invoiceStatus === "Paid" || isVoided ? 0 : amountDue,
        status: invoiceStatus,
        refundEntitlement,
        refundPaid: 0,
        refundDue: refundEntitlement,
        isVoided,
        confirmedAt: EARLY,
        issuedAt: EARLY
    });
    return { entry, invoice };
};
const makePayment = async (invoice, participant, status, reference) => {
    counter += 1;
    return Payment.create({
        invoice: invoice._id,
        entry: invoice.entry,
        event: invoice.event,
        participant: participant.user._id,
        amount: invoice.amountDue,
        reference: reference || `S11-REF-${counter}`,
        normalizedReference: (reference || `S11-REF-${counter}`)
            .trim().toLowerCase(),
        status,
        submittedAt: EARLY,
        reviewedAt: status === "Pending" ? null : EARLY,
        reviewedBy: status === "Pending" ? null : admin.user._id
    });
};
const setClock = (date) => Festival.updateOne(
    { _id: "UNIVERSITY_TECH_FESTIVAL" },
    { $set: { festivalClock: date } }
);

before(async () => {
    replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: "wiredTiger" }
    });
    await mongoose.connect(replSet.getUri("techfest-test11"));
    admin = await makeUser("Admin");
    organizer = await makeUser("Organizer");
    organizer2 = await makeUser("Organizer");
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

test("financial report reconciles mixed statuses and joint organizer/event filters", async () => {
    const eventA = await makeEvent(organizer);
    const eventB = await makeEvent(organizer2, { isCancelled: true });
    const p1 = await makeUser();
    const p2 = await makeUser();
    const p3 = await makeUser();
    const a = await makeEntryInvoice(eventA, p1, {
        refundEntitlement: 720, invoiceStatus: "Voided", isVoided: true,
        status: "Withdrawn"
    });
    await makePayment(a.invoice, p1, "Verified", "S11-Main-Ref");
    await Refund.create({
        event: eventA._id, invoice: a.invoice._id, entry: a.entry._id,
        participant: p1.user._id, amount: 200,
        transactionId: "S11-TXN-1", normalizedTransactionId: "s11-txn-1",
        reason: "VoluntaryWithdrawal", recordedBy: admin.user._id,
        recordedAt: EARLY
    });
    const pending = await makeEntryInvoice(eventA, p2, {
        invoiceStatus: "Unpaid"
    });
    await makePayment(pending.invoice, p2, "Pending");
    await makePayment(pending.invoice, p2, "Rejected");
    await EventRegistration.create({
        event: eventA._id, entryType: "Individual",
        participant: p3.user._id, submissionDivision: "B",
        submittedAt: OPENING, status: "Waiting"
    });
    const b = await makeEntryInvoice(eventB, p3, {
        refundEntitlement: 800, invoiceStatus: "Voided", isVoided: true,
        status: "Withdrawn"
    });
    await makePayment(b.invoice, p3, "Verified");
    await makePayment(b.invoice, p3, "Voided");

    const all = await call("/api/admin/reports/financial", {
        token: admin.token
    });
    assert.equal(all.status, 200, JSON.stringify(all.data));
    assert.equal(all.data.summary.verifiedReceipts, 1600);
    assert.equal(all.data.summary.refundsPaid, 200);
    assert.equal(all.data.summary.refundsOutstanding, 1320);
    assert.equal(all.data.summary.netCashRetained, 1400);
    assert.equal(all.data.summary.entryCountsByStatus.Withdrawn, 2);
    assert.equal(all.data.summary.entryCountsByStatus.Confirmed, 1);
    assert.equal(all.data.summary.entryCountsByStatus.Waiting, 1);

    const joint = await call(
        `/api/admin/reports/financial?organizerId=${organizer.user._id}` +
        `&eventId=${eventA._id}&page=1&limit=2`,
        { token: admin.token }
    );
    assert.equal(joint.status, 200);
    assert.equal(joint.data.summary.verifiedReceipts, 800);
    assert.equal(joint.data.summary.refundsOutstanding, 520);
    assert.equal(joint.data.summary.netCashRetained, 600);
    assert.equal(joint.data.entries.length, 2);
    assert.equal(joint.data.pagination.total, 3);
    assert.equal(joint.data.byEvent.length, 1);
    assert.equal(joint.data.byOrganizer[0].netCashRetained, 600);

    const mismatch = await call(
        `/api/admin/reports/financial?organizerId=${organizer2.user._id}` +
        `&eventId=${eventA._id}`,
        { token: admin.token }
    );
    assert.equal(mismatch.status, 200);
    assert.equal(mismatch.data.summary.totalEntries, 0);
    assert.equal(mismatch.data.summary.netCashRetained, 0);

    const forbidden = await call("/api/admin/reports/financial", {
        token: organizer.token
    });
    assert.ok([401, 403].includes(forbidden.status));
    const invalid = await call(
        "/api/admin/reports/financial?organizerId=nope",
        { token: admin.token }
    );
    assert.equal(invalid.status, 400);
});

test("history lookup by entry and trimmed case-insensitive reference match", async () => {
    const event = await makeEvent(organizer);
    const participant = await makeUser();
    const { entry, invoice } = await makeEntryInvoice(event, participant, {
        refundEntitlement: 720, invoiceStatus: "Voided", isVoided: true,
        status: "Withdrawn"
    });
    await makePayment(invoice, participant, "Verified", "  S11-Lookup-9  ");
    await Refund.create({
        event: event._id, invoice: invoice._id, entry: entry._id,
        participant: participant.user._id, amount: 120,
        transactionId: "S11-TXN-9", normalizedTransactionId: "s11-txn-9",
        reason: "VoluntaryWithdrawal", recordedBy: admin.user._id,
        recordedAt: EARLY
    });

    const byEntry = await call(
        `/api/admin/reports/history?entryId=${entry._id}`,
        { token: admin.token }
    );
    const byReference = await call(
        "/api/admin/reports/history?reference=%20s11-lookup-9%20",
        { token: admin.token }
    );
    assert.equal(byEntry.status, 200, JSON.stringify(byEntry.data));
    assert.equal(byReference.status, 200, JSON.stringify(byReference.data));
    assert.equal(byEntry.data.statement.originalFee, 1000);
    assert.equal(byEntry.data.statement.discountAmount, 200);
    assert.equal(byEntry.data.statement.verifiedAmount, 800);
    assert.equal(byEntry.data.statement.refundStillDue, 600);
    assert.equal(
        byReference.data.entry.id || byReference.data.entry._id,
        byEntry.data.entry.id || byEntry.data.entry._id
    );
    assert.ok(!JSON.stringify(byEntry.data).includes("@test.local"));

    const waitingParticipant = await makeUser();
    const waiting = await EventRegistration.create({
        event: event._id, entryType: "Individual",
        participant: waitingParticipant.user._id,
        submissionDivision: "B", submittedAt: OPENING, status: "Waiting"
    });
    const noInvoice = await call(
        `/api/admin/reports/history?entryId=${waiting._id}`,
        { token: admin.token }
    );
    assert.equal(noInvoice.status, 200);
    assert.equal(noInvoice.data.statement, null);

    for (const [path, status] of [
        ["/api/admin/reports/history", 400],
        [`/api/admin/reports/history?entryId=${entry._id}&reference=x`, 400],
        ["/api/admin/reports/history?entryId=nope", 400],
        [`/api/admin/reports/history?entryId=${new mongoose.Types.ObjectId()}`, 404],
        ["/api/admin/reports/history?reference=missing-ref", 404]
    ]) {
        const result = await call(path, { token: admin.token });
        assert.equal(result.status, status, path);
    }
});

test("audit trace filters jointly, paginates, identifies System and sanitizes secrets", async () => {
    const event = await makeEvent(organizer);
    const other = await makeEvent(organizer);
    await AuditLog.create([
        {
            actorType: "System", actor: null, actorLabel: "System",
            action: "EntryPromotedBySettlement",
            entityType: "EventRegistration",
            entity: new mongoose.Types.ObjectId(), event: event._id,
            occurredAt: EARLY,
            before: { status: "Waiting" },
            after: { status: "Confirmed", design: 99, email: "x@test.local" },
            details: { grounds: "private", amount: 800 }
        },
        {
            actorType: "User", actor: admin.user._id,
            action: "AppealAccepted", entityType: "Appeal",
            entity: new mongoose.Types.ObjectId(), event: event._id,
            occurredAt: EARLY,
            before: { status: "Pending", certifiedScore: 91 },
            after: { status: "Accepted", rank: 1 },
            details: { reasons: "reviewed", members: ["secret"] }
        },
        {
            actorType: "User", actor: admin.user._id,
            action: "EventCancelled", entityType: "Event",
            entity: other._id, event: other._id, occurredAt: EARLY,
            before: { isCancelled: false }, after: { isCancelled: true }
        }
    ]);

    const system = await call(
        `/api/admin/audit?eventId=${event._id}` +
        "&action=EntryPromotedBySettlement&actorType=System",
        { token: admin.token }
    );
    assert.equal(system.status, 200, JSON.stringify(system.data));
    assert.equal(system.data.auditLogs.length, 1);
    assert.equal(system.data.auditLogs[0].actorType, "System");
    assert.equal(system.data.auditLogs[0].actorLabel, "System");
    const serialized = JSON.stringify(system.data.auditLogs);
    assert.ok(!serialized.includes("x@test.local"));
    assert.ok(!serialized.includes("private"));
    assert.ok(!serialized.includes("99"));

    const page = await call(
        `/api/admin/audit?eventId=${event._id}&page=1&limit=1`,
        { token: admin.token }
    );
    assert.equal(page.data.auditLogs.length, 1);
    assert.ok(page.data.pagination.total >= 2);
    assert.ok(page.data.actions.some(
        (item) => (item.action || item) === "AppealAccepted"
    ));

    const forbidden = await call("/api/admin/audit", {
        token: organizer.token
    });
    assert.ok([401, 403].includes(forbidden.status));
    const invalid = await call("/api/admin/audit?actorType=Robot", {
        token: admin.token
    });
    assert.equal(invalid.status, 400);
});

test("allocation, publication, venue, registration and clock expiry write audit records", async () => {
    await setClock(EARLY);
    const venueResult = await call("/api/admin/venues", {
        method: "POST", token: admin.token,
        body: { code: "S11HALL", name: "Section11 Hall", capacity: 50 }
    });
    assert.equal(venueResult.status, 201, JSON.stringify(venueResult.data));
    const venueId = venueResult.data.venue._id || venueResult.data.venue.id;
    const venueUpdate = await call(`/api/admin/venues/${venueId}`, {
        method: "PUT", token: admin.token, body: { capacity: 60 }
    });
    assert.equal(venueUpdate.status, 200, JSON.stringify(venueUpdate.data));

    const event = await makeEvent(organizer, {
        isPublished: false,
        openingTime: new Date("2027-01-10T09:00:00+05:00"),
        closingTime: new Date("2027-01-11T09:00:00+05:00")
    });
    const published = await call(
        `/api/organizer/events/${event._id}/publish`,
        { method: "PUT", token: organizer.token }
    );
    assert.equal(published.status, 200, JSON.stringify(published.data));
    const scheduled = await call(
        `/api/organizer/events/${event._id}/schedule`,
        {
            method: "PUT", token: organizer.token,
            body: {
                festivalDay: 1, venueId, sessionStart: "09:00",
                sessionEnd: "10:30", expectedScheduleVersion: 0,
                judgeIds: []
            }
        }
    );
    assert.equal(scheduled.status, 200, JSON.stringify(scheduled.data));
    const identical = await call(
        `/api/organizer/events/${event._id}/schedule`,
        {
            method: "PUT", token: organizer.token,
            body: {
                festivalDay: 1, venueId, sessionStart: "09:00",
                sessionEnd: "10:30", expectedScheduleVersion: 1,
                judgeIds: []
            }
        }
    );
    assert.equal(identical.status, 200, JSON.stringify(identical.data));

    await setClock(new Date("2027-01-10T10:00:00+05:00"));
    const participant = await makeUser();
    const registered = await call("/api/participant/registrations", {
        method: "POST", token: participant.token,
        body: { eventId: event._id }
    });
    assert.equal(registered.status, 201, JSON.stringify(registered.data));

    const waitingParticipant = await makeUser();
    await EventRegistration.create({
        event: event._id, entryType: "Individual",
        participant: waitingParticipant.user._id,
        submissionDivision: "B", submittedAt: OPENING, status: "Waiting"
    });
    const advanced = await call("/api/festival/clock/advance", {
        method: "PUT", token: admin.token,
        body: { festivalClock: "2027-01-11T10:00:00+05:00" }
    });
    assert.equal(advanced.status, 200, JSON.stringify(advanced.data));

    for (const action of [
        "VenueCreated", "VenueUpdated", "EventPublished",
        "EventAllocated", "EntryConfirmed", "WaitingListExpired"
    ]) {
        const count = await AuditLog.countDocuments({ action });
        assert.ok(count >= 1, action);
    }
    assert.equal(await AuditLog.countDocuments({
        action: "EventAllocated", event: event._id
    }), 1);
    const expiry = await AuditLog.findOne({
        action: "WaitingListExpired", event: event._id
    });
    assert.equal(expiry.actorType, "System");
    const allocation = await AuditLog.findOne({
        action: "EventAllocated", event: event._id
    });
    assert.equal(allocation.actor.toString(), organizer.user._id.toString());
    assert.ok(allocation.after.venueCode === "S11HALL" ||
        allocation.after.venue?.code === "S11HALL" ||
        allocation.after.venueCode);
    await setClock(EARLY);
});
