import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";

process.env.JWT_SECRET = "section6-test-secret";

const { createApp } = await import("../server.js");
const { default: Festival } = await import("../models/Festival.js");
const { default: User } = await import("../models/User.js");
const { default: Event } = await import("../models/Event.js");
const { default: Venue } = await import("../models/Venue.js");
const { default: EventRegistration } =
    await import("../models/EventRegistration.js");
const { default: Invoice } = await import("../models/Invoice.js");
const { default: Payment } = await import("../models/Payment.js");
const { default: Attendance } = await import("../models/Attendance.js");
const { default: AuditLog } = await import("../models/AuditLog.js");
const { evaluateQualification, requiredPresentCount } =
    await import("../utils/attendance.js");

let replSet, server, base, admin, organizer, otherOrganizer, venue;
let counter = 0;

const OPENING = new Date("2027-01-01T09:00:00+05:00");
const CLOSING = new Date("2027-01-05T09:00:00+05:00");
const AFTER_CLOSING = new Date("2027-01-05T09:00:00+05:00");
const BEFORE_CLOSING = new Date("2027-01-04T09:00:00+05:00");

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
        name: `Section6 User ${counter}`,
        email: `section6-${counter}@test.local`,
        password: "password123",
        role,
        ...(role === "Participant"
            ? { university: "U", division: "B" }
            : {})
    });
    return { user, token: tokenFor(user) };
};

const makeEvent = async (overrides = {}) => {
    counter += 1;
    return Event.create({
        code: `S6E${String(counter).padStart(3, "0")}`,
        title: `Section6 Event ${counter}`,
        description: "Test event",
        format: "Workshop",
        capacity: 10,
        fee: 1000,
        openingTime: OPENING,
        closingTime: CLOSING,
        organizer: organizer.user._id,
        isPublished: true,
        isScheduled: true,
        festivalDay: 1,
        venue: venue._id,
        sessionStart: new Date("2027-01-10T09:00:00+05:00"),
        sessionEnd: new Date("2027-01-10T10:30:00+05:00"),
        scheduleVersion: 1,
        ...overrides
    });
};

const setClock = (date) =>
    Festival.updateOne(
        { _id: "UNIVERSITY_TECH_FESTIVAL" },
        { $set: { festivalClock: date } }
    );

// Directly seed a confirmed entry + invoice (+ verified payment) so
// attendance tests do not depend on the registration/payment flows.
const makeEntry = async (
    event,
    members,
    {
        amountDue = 1000,
        status = "Paid",
        amountPaid = amountDue,
        balanceDue = 0,
        verifiedAmount = amountDue,
        teamName = null
    } = {}
) => {
    counter += 1;
    const isTeam = members.length > 1 || Boolean(teamName);
    const captain = members[0];
    const entry = await EventRegistration.create({
        event: event._id,
        entryType: isTeam ? "Team" : "Individual",
        teamName: isTeam ? teamName || `Team ${counter}` : null,
        originalTeamName: isTeam ? teamName || `Team ${counter}` : null,
        participant: captain.user._id,
        captain: isTeam ? captain.user._id : null,
        originalCaptain: isTeam ? captain.user._id : null,
        members: isTeam
            ? members.map((member) => ({
                  participant: member.user._id,
                  division: "B"
              }))
            : [],
        originalMembers: isTeam
            ? members.map((member) => ({
                  participant: member.user._id,
                  division: "B"
              }))
            : [],
        rosterLocked: isTeam,
        submissionDivision: "B",
        submittedAt: OPENING,
        confirmedAt: new Date("2027-01-02T09:00:00+05:00"),
        status: "Confirmed"
    });

    const invoice = await Invoice.create({
        entry: entry._id,
        event: event._id,
        eventCode: event.code,
        eventTitle: event.title,
        entryType: entry.entryType,
        teamName: entry.teamName,
        participants: members.map((member) => member.user._id),
        paymentAuthorizedUser: captain.user._id,
        originalFee: amountDue,
        discountPercentage: 0,
        discountAmount: 0,
        amountDue,
        amountPaid,
        balanceDue,
        status,
        confirmedAt: entry.confirmedAt,
        issuedAt: entry.confirmedAt
    });

    if (verifiedAmount > 0) {
        await Payment.create({
            invoice: invoice._id,
            entry: entry._id,
            event: event._id,
            participant: captain.user._id,
            amount: verifiedAmount,
            reference: `S6REF${counter}`,
            normalizedReference: `s6ref${counter}`,
            status: "Verified",
            submittedAt: entry.confirmedAt,
            reviewedAt: entry.confirmedAt,
            reviewedBy: admin.user._id
        });
    }

    return { entry, invoice };
};

const openAttendance = (event, token = organizer.token) =>
    call(`/api/organizer/events/${event._id}/attendance/open`, {
        method: "POST",
        token,
        body: {}
    });

const getAttendance = (event, token = organizer.token) =>
    call(`/api/organizer/events/${event._id}/attendance`, { token });

const saveAttendance = (event, updates, expectedAttendanceVersion) =>
    call(`/api/organizer/events/${event._id}/attendance`, {
        method: "PUT",
        token: organizer.token,
        body: { updates, expectedAttendanceVersion }
    });

const finalizeAttendance = (event, expectedAttendanceVersion) =>
    call(`/api/organizer/events/${event._id}/attendance/finalize`, {
        method: "PUT",
        token: organizer.token,
        body: { expectedAttendanceVersion }
    });

const decision = (seeded, member, status) => ({
    registrationId: seeded.entry._id.toString(),
    participantId: member.user._id.toString(),
    status
});

before(async () => {
    replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: "wiredTiger" }
    });
    await mongoose.connect(replSet.getUri("techfest-test6"));

    admin = await makeUser("Admin");
    organizer = await makeUser("Organizer");
    otherOrganizer = await makeUser("Organizer");
    venue = await Venue.create({
        code: "HALL01",
        name: "Main Hall",
        capacity: 200
    });

    await Festival.create({
        name: "University Technology Festival",
        startDate: new Date("2027-01-10T00:00:00+05:00"),
        endDate: new Date("2027-01-12T23:59:59+05:00"),
        festivalClock: BEFORE_CLOSING,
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

test("open guards, eligibility DTO, idempotent open, and freeze guards", async () => {
    await setClock(BEFORE_CLOSING);
    const participant = await makeUser();
    const event = await makeEvent();
    const seeded = await makeEntry(event, [participant]);

    const tooEarly = await openAttendance(event);
    assert.equal(tooEarly.status, 400);
    assert.match(tooEarly.data.message, /after event registration closes/);

    const notOpened = await getAttendance(event);
    assert.equal(notOpened.status, 404);
    assert.equal(notOpened.data.attendance, null);
    assert.equal(notOpened.data.canOpen, false);
    assert.match(notOpened.data.canOpenReason, /registration closes/);

    const organizerEvents = await call("/api/organizer/events", {
        token: organizer.token
    });
    const listed = organizerEvents.data.events.find(
        (item) => item._id === event._id.toString()
    );
    assert.equal(listed.attendanceStatus, "NotOpened");
    assert.equal(listed.canOpenAttendance, false);
    assert.ok(listed.code && listed.title);

    await setClock(AFTER_CLOSING);

    const unscheduled = await makeEvent({
        isScheduled: false,
        festivalDay: null,
        venue: null,
        sessionStart: null,
        sessionEnd: null
    });
    assert.equal((await openAttendance(unscheduled)).status, 400);

    const unpublished = await makeEvent({ isPublished: false });
    const unpublishedResult = await openAttendance(unpublished);
    assert.equal(unpublishedResult.status, 400);
    assert.match(unpublishedResult.data.message, /published/);

    const cancelled = await makeEvent({ isCancelled: true });
    assert.equal((await openAttendance(cancelled)).status, 400);

    assert.equal(
        (await openAttendance(event, otherOrganizer.token)).status,
        404
    );
    const invalid = await call(
        "/api/organizer/events/not-an-id/attendance/open",
        { method: "POST", token: organizer.token, body: {} }
    );
    assert.equal(invalid.status, 400);

    const opened = await openAttendance(event);
    assert.equal(opened.status, 201, JSON.stringify(opened.data));
    assert.equal(opened.data.attendance.totalEntries, 1);
    assert.equal(opened.data.attendance.entries[0].payment.isFullySettled, true);
    assert.equal(
        opened.data.attendance.entries[0].qualification.status,
        "NotApplicable"
    );
    assert.equal(opened.data.attendance.schedule.venueCode, "HALL01");

    const retry = await openAttendance(event);
    assert.equal(retry.status, 200);
    assert.equal(retry.data.alreadyOpened, true);
    assert.equal(
        retry.data.attendance.attendanceId,
        opened.data.attendance.attendanceId
    );
    assert.equal(
        await AuditLog.countDocuments({
            action: "AttendanceOpened",
            event: event._id
        }),
        1
    );

    // Schedule, cancellation, deletion and withdrawal are frozen.
    const move = await call(`/api/organizer/events/${event._id}/schedule`, {
        method: "PUT",
        token: organizer.token,
        body: {
            festivalDay: 1,
            venueId: venue._id,
            sessionStart: "11:00",
            sessionEnd: "12:00",
            expectedScheduleVersion: 1,
            judgeIds: []
        }
    });
    assert.equal(move.status, 409, JSON.stringify(move.data));

    const cancel = await call(`/api/admin/events/${event._id}/cancel`, {
        method: "POST",
        token: admin.token,
        body: { reason: "Testing cancellation guard" }
    });
    assert.equal(cancel.status, 409, JSON.stringify(cancel.data));

    const deletion = await call(`/api/admin/events/${event._id}`, {
        method: "DELETE",
        token: admin.token
    });
    assert.equal(deletion.status, 409);
    assert.ok(await Event.findById(event._id));

    // Even if the clock moves back into the registration window,
    // the frozen roster cannot be withdrawn.
    await setClock(BEFORE_CLOSING);
    const withdraw = await call(
        `/api/participant/registrations/${seeded.entry._id}/withdraw`,
        { method: "PUT", token: participant.token, body: {} }
    );
    assert.equal(withdraw.status, 400);
    assert.match(withdraw.data.message, /attendance has opened/);
    await setClock(AFTER_CLOSING);
});

test("present requires reconciled fully-settled entry; save is versioned and idempotent", async () => {
    await setClock(AFTER_CLOSING);
    const paid = await makeUser();
    const inconsistent = await makeUser();
    const unpaid = await makeUser();
    const event = await makeEvent();
    const paidEntry = await makeEntry(event, [paid]);
    // Invoice claims Paid, but no verified payment covers it.
    const inconsistentEntry = await makeEntry(event, [inconsistent], {
        verifiedAmount: 0
    });
    const unpaidEntry = await makeEntry(event, [unpaid], {
        status: "Unpaid",
        amountPaid: 0,
        balanceDue: 1000,
        verifiedAmount: 0
    });

    const opened = await openAttendance(event);
    assert.equal(opened.status, 201);
    const dtoEntries = opened.data.attendance.entries;
    const inconsistentDto = dtoEntries.find(
        (entry) =>
            entry.registrationId === inconsistentEntry.entry._id.toString()
    );
    assert.equal(inconsistentDto.payment.isFullyPaid, true);
    assert.equal(inconsistentDto.payment.isFullySettled, false);
    assert.match(
        inconsistentDto.members[0].presentUnavailableReason,
        /Verified payments/
    );

    const badPresent = await saveAttendance(
        event,
        [decision(inconsistentEntry, inconsistent, "Present")],
        0
    );
    assert.equal(badPresent.status, 400);
    assert.match(badPresent.data.message, /not fully settled/);

    const saved = await saveAttendance(
        event,
        [
            decision(paidEntry, paid, "Present"),
            decision(unpaidEntry, unpaid, "Absent")
        ],
        0
    );
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    assert.equal(saved.data.attendance.changedCount, 2);
    assert.equal(saved.data.attendance.attendanceVersion, 1);

    const repeat = await saveAttendance(
        event,
        [
            decision(paidEntry, paid, "Present"),
            decision(unpaidEntry, unpaid, "Absent")
        ],
        1
    );
    assert.equal(repeat.status, 200);
    assert.equal(repeat.data.attendance.unchanged, true);
    assert.equal(repeat.data.attendance.attendanceVersion, 1);
    assert.equal(
        await AuditLog.countDocuments({
            action: "AttendanceUpdated",
            event: event._id
        }),
        1
    );

    const stale = await saveAttendance(
        event,
        [decision(inconsistentEntry, inconsistent, "Absent")],
        0
    );
    assert.equal(stale.status, 409);
    assert.equal(stale.data.currentAttendance.attendanceVersion, 1);
    assert.equal(stale.data.currentAttendance.pendingCount, 1);
});

test("qualification boundaries, finalization lock, participant privacy", async () => {
    // Required headcount is ceil(75%), captain counted once in roster.
    assert.deepEqual(
        [1, 2, 3, 4, 5, 6, 7, 8].map(requiredPresentCount),
        [1, 2, 3, 3, 4, 5, 6, 6]
    );
    const fakeEntry = (size, presentIndexes, captainIndex = 0) => ({
        submittedRosterSize: size,
        originalCaptain: `u${captainIndex}`,
        members: Array.from({ length: size }, (_, index) => ({
            participant: `u${index}`,
            status: presentIndexes.includes(index) ? "Present" : "Absent"
        }))
    });
    assert.equal(
        evaluateQualification(fakeEntry(4, [0, 1, 2]), "Competition", true)
            .status,
        "Eligible"
    );
    assert.equal(
        evaluateQualification(fakeEntry(4, [1, 2, 3]), "Competition", true)
            .status,
        "Excluded"
    );
    assert.equal(
        evaluateQualification(fakeEntry(5, [0, 1, 2]), "Competition", true)
            .status,
        "Excluded"
    );
    assert.equal(
        evaluateQualification(fakeEntry(5, [0, 1, 2, 3]), "Competition", true)
            .status,
        "Eligible"
    );

    await setClock(AFTER_CLOSING);
    const event = await makeEvent({ format: "Competition", capacity: 10 });
    const teamA = await Promise.all([
        makeUser(),
        makeUser(),
        makeUser(),
        makeUser()
    ]);
    const teamB = await Promise.all([
        makeUser(),
        makeUser(),
        makeUser(),
        makeUser(),
        makeUser()
    ]);
    const teamC = await Promise.all([
        makeUser(),
        makeUser(),
        makeUser(),
        makeUser()
    ]);
    const entryA = await makeEntry(event, teamA, { teamName: "Alpha" });
    const entryB = await makeEntry(event, teamB, { teamName: "Bravo" });
    const entryC = await makeEntry(event, teamC, { teamName: "Charlie" });

    await openAttendance(event);

    const pendingFinalize = await finalizeAttendance(event, 0);
    assert.equal(pendingFinalize.status, 400);
    assert.match(pendingFinalize.data.message, /still need/);

    const updates = [
        // Alpha: captain + 2 = 3/4, eligible.
        decision(entryA, teamA[0], "Present"),
        decision(entryA, teamA[1], "Present"),
        decision(entryA, teamA[2], "Present"),
        decision(entryA, teamA[3], "Absent"),
        // Bravo: captain + 2 = 3/5, excluded (needs 4).
        decision(entryB, teamB[0], "Present"),
        decision(entryB, teamB[1], "Present"),
        decision(entryB, teamB[2], "Present"),
        decision(entryB, teamB[3], "Absent"),
        decision(entryB, teamB[4], "Absent"),
        // Charlie: captain absent, 3/4 present, excluded for captain.
        decision(entryC, teamC[0], "Absent"),
        decision(entryC, teamC[1], "Present"),
        decision(entryC, teamC[2], "Present"),
        decision(entryC, teamC[3], "Present")
    ];
    const saved = await saveAttendance(event, updates, 0);
    assert.equal(saved.status, 200, JSON.stringify(saved.data));

    const finalized = await finalizeAttendance(event, 1);
    assert.equal(finalized.status, 200, JSON.stringify(finalized.data));
    assert.equal(finalized.data.attendance.summary.eligibleEntries, 1);
    assert.equal(finalized.data.attendance.summary.excludedEntries, 2);
    const bravo = finalized.data.attendance.entries.find(
        (entry) => entry.teamName === "Bravo"
    );
    assert.equal(bravo.qualification.status, "Excluded");
    assert.equal(bravo.requiredPresentCount, 4);
    assert.match(bravo.exclusionReason, /Only 3 of 5/);
    const charlie = finalized.data.attendance.entries.find(
        (entry) => entry.teamName === "Charlie"
    );
    assert.match(charlie.exclusionReason, /captain was absent/);
    assert.doesNotMatch(charlie.exclusionReason, /Only/);

    const repeatFinalize = await finalizeAttendance(event, 999);
    assert.equal(repeatFinalize.status, 200);
    assert.equal(repeatFinalize.data.alreadyFinalized, true);
    assert.equal(
        repeatFinalize.data.attendance.finalizedAt,
        finalized.data.attendance.finalizedAt
    );
    assert.equal(
        await AuditLog.countDocuments({
            action: "AttendanceFinalized",
            event: event._id
        }),
        1
    );

    const sameSave = await saveAttendance(
        event,
        [decision(entryA, teamA[0], "Present")],
        2
    );
    assert.equal(sameSave.status, 200);
    assert.equal(sameSave.data.attendance.unchanged, true);

    const conflictingSave = await saveAttendance(
        event,
        [decision(entryA, teamA[0], "Absent")],
        2
    );
    assert.equal(conflictingSave.status, 409);

    // Participant sees own team outcome + reason, not other teams.
    const bravoMember = await call("/api/participant/attendance", {
        token: teamB[1].token
    });
    assert.equal(bravoMember.status, 200);
    assert.equal(bravoMember.data.attendance.length, 1);
    assert.equal(bravoMember.data.attendance[0].ownStatus, "Present");
    assert.match(
        bravoMember.data.attendance[0].exclusionReason,
        /Only 3 of 5/
    );
    assert.equal(
        JSON.stringify(bravoMember.data).includes("Alpha"),
        false
    );

    const outsider = await makeUser();
    const outsiderView = await call(
        `/api/participant/registrations/${entryB.entry._id}/attendance`,
        { token: outsider.token }
    );
    assert.equal(outsiderView.status, 404);

    const registrations = await call("/api/participant/registrations", {
        token: teamA[0].token
    });
    const own = registrations.data.registrations.find(
        (registration) =>
            registration._id === entryA.entry._id.toString()
    );
    assert.equal(own.attendance.ownStatus, "Present");
    assert.equal(own.attendance.qualification.status, "Eligible");
    assert.ok(registrations.data.schedule.confirmedSessions.length >= 1);
});

test("workshop finalization has no competitive qualification; zero charge is settled", async () => {
    await setClock(AFTER_CLOSING);
    const participant = await makeUser();
    const event = await makeEvent({ fee: 0 });
    const seeded = await makeEntry(event, [participant], {
        amountDue: 0,
        amountPaid: 0,
        balanceDue: 0,
        verifiedAmount: 0
    });
    await openAttendance(event);
    const saved = await saveAttendance(
        event,
        [decision(seeded, participant, "Present")],
        0
    );
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    const finalized = await finalizeAttendance(event, 1);
    assert.equal(finalized.status, 200);
    assert.equal(finalized.data.attendance.workshopCompleted, true);
    assert.equal(finalized.data.attendance.summary.eligibleEntries, 0);
    assert.equal(
        finalized.data.attendance.entries[0].qualification.status,
        "NotApplicable"
    );

    const own = await call("/api/participant/attendance", {
        token: participant.token
    });
    assert.equal(own.data.attendance[0].ownStatus, "Present");
    assert.equal(own.data.attendance[0].qualification.status, "NotApplicable");
});

test("simultaneous open and save/finalize races stay consistent", async () => {
    await setClock(AFTER_CLOSING);
    const participant = await makeUser();
    const event = await makeEvent();
    const seeded = await makeEntry(event, [participant]);

    const opens = await Promise.all([
        openAttendance(event),
        openAttendance(event)
    ]);
    assert.deepEqual(
        opens.map((result) => result.status).sort(),
        [200, 201]
    );
    assert.equal(
        opens[0].data.attendance.attendanceId,
        opens[1].data.attendance.attendanceId
    );
    assert.equal(await Attendance.countDocuments({ event: event._id }), 1);
    assert.equal(
        await AuditLog.countDocuments({
            action: "AttendanceOpened",
            event: event._id
        }),
        1
    );

    // Save the last decision racing finalize: either order is valid,
    // but attendance must never finalize with a pending member.
    const [saveResult, finalizeResult] = await Promise.all([
        saveAttendance(event, [decision(seeded, participant, "Present")], 0),
        finalizeAttendance(event, 0)
    ]);
    assert.equal(saveResult.status, 200, JSON.stringify(saveResult.data));
    assert.ok([200, 400, 409].includes(finalizeResult.status));

    const stored = await Attendance.findOne({ event: event._id });
    if (stored.isFinalized) {
        assert.equal(stored.entries[0].members[0].status, "Present");
    } else {
        const version = stored.attendanceVersion || 0;
        const finalized = await finalizeAttendance(event, version);
        assert.equal(finalized.status, 200, JSON.stringify(finalized.data));
    }
    assert.equal(
        await AuditLog.countDocuments({
            action: "AttendanceFinalized",
            event: event._id
        }),
        1
    );
});
