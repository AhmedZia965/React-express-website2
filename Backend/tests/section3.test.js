import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";

process.env.JWT_SECRET = "test-only-secret";

const { createApp } = await import("../server.js");
const { default: Festival } = await import("../models/Festival.js");
const { default: User } = await import("../models/User.js");
const { default: Venue } = await import("../models/Venue.js");
const { default: Event } = await import("../models/Event.js");
const { default: EventRegistration } = await import("../models/EventRegistration.js");
const { default: Notification } = await import("../models/Notification.js");
const { default: Attendance } = await import("../models/Attendance.js");
const { default: Invoice } = await import("../models/Invoice.js");

let replSet, server, base;
const tok = {};
const U = {};
const V = {};
let counter = 0;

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

const tokenFor = (user) => jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET);

const makeEvent = async (overrides = {}) => {
    counter += 1;
    return Event.create({
        code: `E${String(counter).padStart(3, "0")}`,
        title: `Event ${counter}`,
        description: "Test event",
        format: "Workshop",
        capacity: 10,
        fee: 100,
        openingTime: new Date("2026-12-25T09:00:00+05:00"),
        closingTime: new Date("2027-01-05T18:00:00+05:00"),
        organizer: U.organizer._id,
        isPublished: true,
        ...overrides
    });
};

const confirm = (event, participant, overrides = {}) =>
    EventRegistration.create({
        event: event._id, entryType: "Individual",
        participant: participant._id, status: "Confirmed",
        submittedAt: new Date("2027-01-01T09:00:00+05:00"),
        confirmedAt: new Date("2027-01-01T09:00:00+05:00"),
        ...overrides
    });

const schedule = (event, body, token = tok.organizer) =>
    call(`/api/organizer/events/${event._id}/schedule`, {
        method: "PUT", token,
        body: {
            festivalDay: 1, venueId: V.hall._id,
            sessionStart: "09:00", sessionEnd: "10:00",
            expectedScheduleVersion: event.scheduleVersion ?? 0,
            judgeIds: [],
            ...body
        }
    });

const freshVersion = async (event) =>
    (await Event.findById(event._id)).scheduleVersion;

before(async () => {
    replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: "wiredTiger" }
    });
    await mongoose.connect(replSet.getUri("techfest-test3"));

    const mk = async (name, role, extra = {}) => {
        const user = await User.create({
            name, email: `${name.toLowerCase().replace(/\s/g, ".")}@test.local`,
            password: "test-password-1", role, ...extra
        });
        return user;
    };
    U.admin = await mk("Admin", "Admin");
    U.organizer = await mk("Organizer One", "Organizer");
    U.organizer2 = await mk("Organizer Two", "Organizer");
    U.p1 = await mk("Participant One", "Participant", { university: "U", division: "B" });
    U.p2 = await mk("Participant Two", "Participant", { university: "U", division: "A" });
    U.p3 = await mk("Participant Three", "Participant", { university: "U", division: "C" });
    U.j1 = await mk("Judge One", "Judge");
    U.j2 = await mk("Judge Two", "Judge");
    U.j3 = await mk("Judge Three", "Judge");
    U.j4 = await mk("Judge Four", "Judge");
    for (const [key, user] of Object.entries(U)) tok[key] = tokenFor(user);

    await Festival.create({
        name: "University Technology Festival",
        startDate: new Date("2027-01-10T00:00:00+05:00"),
        endDate: new Date("2027-01-12T23:59:59+05:00"),
        festivalClock: new Date("2027-01-01T10:00:00+05:00"),
        configuredBy: U.admin._id
    });

    V.hall = await Venue.create({ code: "HALL01", name: "Main Hall", capacity: 200 });
    V.lab = await Venue.create({ code: "LAB01", name: "Computer Lab 1", capacity: 40 });
    V.small = await Venue.create({ code: "SMALL1", name: "Small Room", capacity: 10 });
    V.other = await Venue.create({ code: "HALL02", name: "Second Hall", capacity: 200 });

    server = createApp().listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    server?.close();
    await mongoose.disconnect();
    await replSet?.stop();
});

test("first allocation notifies confirmed participants; current allocation retrievable", async () => {
    const event = await makeEvent();
    await confirm(event, U.p1);

    const res = await schedule(event, {});
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.schedule.isScheduled, true);
    assert.equal(res.data.schedule.scheduleVersion, 1);
    assert.equal(res.data.schedule.requiredVenueSeats, 10);
    assert.equal(res.data.schedule.notifiedParticipants, 1);
    // 09:00 PKT on festival day 1
    assert.equal(new Date(res.data.schedule.sessionStart).toISOString(),
        new Date("2027-01-10T09:00:00+05:00").toISOString());

    const notes = await Notification.find({ event: event._id, action: "EventScheduled" });
    assert.equal(notes.length, 1);
    assert.equal(notes[0].recipient.toString(), U.p1._id.toString());

    const current = await call(`/api/organizer/events/${event._id}/schedule`, { token: tok.organizer });
    assert.equal(current.status, 200);
    assert.equal(current.data.schedule.venue.code, "HALL01");
    assert.equal(current.data.schedule.scheduleVersion, 1);
    assert.equal(current.data.schedule.canSchedule, true);
    assert.equal(current.data.schedule.requiredVenueSeats, 10);

    // Other organizer cannot see it
    const foreign = await call(`/api/organizer/events/${event._id}/schedule`, { token: tok.organizer2 });
    assert.equal(foreign.status, 404);
});

test("move notifies again; identical resubmission is a no-op", async () => {
    const event = await makeEvent();
    await confirm(event, U.p2);
    let res = await schedule(event, { festivalDay: 2, sessionStart: "09:00", sessionEnd: "10:00" });
    assert.equal(res.status, 200, JSON.stringify(res.data));

    res = await schedule(event, {
        festivalDay: 2, sessionStart: "11:00", sessionEnd: "12:30",
        expectedScheduleVersion: 1
    });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.schedule.scheduleVersion, 2);
    assert.equal(res.data.schedule.notifiedParticipants, 1);
    assert.equal(await Notification.countDocuments({ event: event._id, action: "EventRescheduled" }), 1);

    const before = await Notification.countDocuments({ event: event._id });
    res = await schedule(event, {
        festivalDay: 2, sessionStart: "11:00", sessionEnd: "12:30",
        expectedScheduleVersion: 2
    });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.schedule.unchanged, true);
    assert.equal(res.data.schedule.scheduleVersion, 2);
    assert.equal(res.data.schedule.notifiedParticipants, 0);
    assert.equal(await Notification.countDocuments({ event: event._id }), before);
});

test("back-to-back sessions in same venue are permitted", async () => {
    const a = await makeEvent();
    const b = await makeEvent();
    assert.equal((await schedule(a, { festivalDay: 3, sessionStart: "09:00", sessionEnd: "10:30" })).status, 200);
    const res = await schedule(b, { festivalDay: 3, sessionStart: "10:30", sessionEnd: "12:00" });
    assert.equal(res.status, 200, JSON.stringify(res.data));
});

test("venue overlap rejected with affected venue record; original programme intact", async () => {
    const a = await makeEvent();
    await schedule(a, { festivalDay: 3, sessionStart: "13:00", sessionEnd: "14:00" });
    const b = await makeEvent();
    await schedule(b, { festivalDay: 3, venueId: V.other._id, sessionStart: "15:00", sessionEnd: "16:00" });

    const res = await schedule(b, {
        festivalDay: 3, venueId: V.hall._id, sessionStart: "13:30", sessionEnd: "14:30",
        expectedScheduleVersion: 1
    });
    assert.equal(res.status, 409, JSON.stringify(res.data));
    assert.equal(res.data.conflicts.length, 1);
    assert.deepEqual(res.data.conflicts[0].conflictTypes, ["Venue"]);
    assert.equal(res.data.conflicts[0].affectedRecords[0].venue.code, "HALL01");
    assert.equal(res.data.currentSchedule.venue.code, "HALL02");

    const stored = await Event.findById(b._id);
    assert.equal(stored.venue.toString(), V.other._id.toString());
    assert.equal(stored.scheduleVersion, 1);
    assert.equal(new Date(stored.sessionStart).toISOString(),
        new Date("2027-01-12T15:00:00+05:00").toISOString());
});

test("participant overlap rejected, naming own entry, without leaking other roster", async () => {
    const a = await makeEvent();
    await confirm(a, U.p3);
    await schedule(a, { festivalDay: 1, venueId: V.other._id, sessionStart: "13:00", sessionEnd: "14:00" });

    const b = await makeEvent();
    const ownEntry = await confirm(b, U.p3);
    const res = await schedule(b, {
        festivalDay: 1, venueId: V.lab._id, sessionStart: "13:30", sessionEnd: "14:30"
    });
    assert.equal(res.status, 409, JSON.stringify(res.data));
    const conflict = res.data.conflicts.find((c) => c.conflictTypes.includes("Participant"));
    assert.ok(conflict, JSON.stringify(res.data.conflicts));
    const record = conflict.affectedRecords.find((r) => r.type === "Participant");
    assert.deepEqual(record.entryIds, [ownEntry._id.toString()]);
    const serialized = JSON.stringify(res.data.conflicts);
    assert.ok(!serialized.includes("Participant Three"));
    assert.ok(!serialized.includes("@test.local"));
    assert.equal((await Event.findById(b._id)).isScheduled, false);
});

test("judge overlap rejected naming the judge; competition needs 3 distinct judges", async () => {
    const comp1 = await makeEvent({ format: "Competition", capacity: 5 });
    let res = await schedule(comp1, {
        festivalDay: 2, venueId: V.lab._id, sessionStart: "13:00", sessionEnd: "14:00",
        judgeIds: [U.j1._id, U.j2._id, U.j3._id]
    });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.schedule.requiredVenueSeats, 20);

    const comp2 = await makeEvent({ format: "Competition", capacity: 5 });
    res = await schedule(comp2, {
        festivalDay: 2, venueId: V.hall._id, sessionStart: "13:30", sessionEnd: "14:30",
        judgeIds: [U.j1._id, U.j4._id, U.j2._id]
    });
    assert.equal(res.status, 409, JSON.stringify(res.data));
    const judgeRecords = res.data.conflicts.flatMap((c) => c.affectedRecords)
        .filter((r) => r.type === "Judge");
    assert.deepEqual(judgeRecords.map((r) => r.judge.name).sort(), ["Judge One", "Judge Two"]);

    // Wrong judge counts / duplicates / workshop judges
    const comp3 = await makeEvent({ format: "Competition", capacity: 5 });
    for (const judgeIds of [[U.j1._id, U.j2._id], [U.j1._id, U.j1._id, U.j2._id],
        [U.j1._id, U.j2._id, U.p1._id]]) {
        const bad = await schedule(comp3, { festivalDay: 2, sessionStart: "16:00", sessionEnd: "17:00", judgeIds });
        assert.equal(bad.status, 400, JSON.stringify(bad.data));
    }
    const workshop = await makeEvent();
    const badWorkshop = await schedule(workshop, {
        festivalDay: 2, sessionStart: "16:00", sessionEnd: "17:00", judgeIds: [U.j1._id]
    });
    assert.equal(badWorkshop.status, 400);
});

test("invalid day/times/duration/venue seats rejected; cannot revert to unscheduled", async () => {
    const event = await makeEvent({ capacity: 20 });
    const cases = [
        { festivalDay: 4 }, { festivalDay: 0 }, { festivalDay: 1.5 },
        { sessionStart: "09:15" }, { sessionStart: "08:30" },
        { sessionStart: "17:30", sessionEnd: "18:30" },
        { sessionStart: "10:00", sessionEnd: "10:00" },
        { sessionStart: "11:00", sessionEnd: "10:00" },
        { venueId: V.small._id }, // 20 places > 10 seats
        { venueId: "not-an-id" }
    ];
    for (const body of cases) {
        const res = await schedule(event, body);
        assert.equal(res.status, 400, `${JSON.stringify(body)} -> ${JSON.stringify(res.data)}`);
    }
    // Competition seat rule regardless of enrolment: 5 teams need 20 seats
    const comp = await makeEvent({ format: "Competition", capacity: 5 });
    const tooSmall = await schedule(comp, {
        venueId: V.small._id, judgeIds: [U.j1._id, U.j2._id, U.j3._id],
        sessionStart: "16:00", sessionEnd: "17:00"
    });
    assert.equal(tooSmall.status, 400);
    assert.match(tooSmall.data.message, /20 seats/);

    // Schedule, then try to unschedule with nulls
    assert.equal((await schedule(event, { festivalDay: 1, sessionStart: "16:00", sessionEnd: "17:00" })).status, 200);
    const unschedule = await call(`/api/organizer/events/${event._id}/schedule`, {
        method: "PUT", token: tok.organizer,
        body: { festivalDay: null, venueId: null, sessionStart: null, sessionEnd: null, expectedScheduleVersion: 1, judgeIds: [] }
    });
    assert.equal(unschedule.status, 400);
    const stored = await Event.findById(event._id);
    assert.equal(stored.isScheduled, true);
    assert.equal(stored.scheduleVersion, 1);
});

test("cancelled and attendance-opened events cannot be scheduled; invalid id is not 500", async () => {
    const cancelled = await makeEvent({ isCancelled: true, cancelledAt: new Date() });
    let res = await schedule(cancelled, {});
    assert.equal(res.status, 409);
    assert.match(res.data.message, /cancelled/i);

    const event = await makeEvent();
    await schedule(event, { festivalDay: 1, venueId: V.other._id, sessionStart: "16:00", sessionEnd: "17:00" });
    const entry = await confirm(event, U.p1);
    const invoice = await Invoice.create({
        entry: entry._id, event: event._id, eventCode: event.code,
        eventTitle: event.title, entryType: "Individual",
        participants: [U.p1._id],
        paymentAuthorizedUser: U.p1._id, originalFee: 100, discountPercentage: 0,
        discountAmount: 0, amountDue: 100, amountPaid: 0, balanceDue: 100,
        status: "Unpaid", confirmedAt: new Date(), issuedAt: new Date()
    });
    await Attendance.create({
        event: event._id, eventCode: event.code, eventTitle: event.title,
        openedBy: U.organizer._id, openedAt: new Date(),
        scheduleSnapshot: {
            festivalDay: 1, venue: V.other._id, venueCode: "HALL02",
            venueName: "Second Hall",
            sessionStart: new Date("2027-01-10T16:00:00+05:00"),
            sessionEnd: new Date("2027-01-10T17:00:00+05:00"),
            scheduleVersion: 1
        },
        entries: [{
            registration: entry._id, invoice: invoice._id, entryType: "Individual",
            submittedRosterSize: 1,
            members: [{ participant: U.p1._id, name: "P", email: "p@test.local" }]
        }]
    });
    res = await schedule(event, {
        festivalDay: 1, venueId: V.other._id, sessionStart: "17:00", sessionEnd: "18:00",
        expectedScheduleVersion: 1
    });
    assert.equal(res.status, 409, JSON.stringify(res.data));
    assert.match(res.data.message, /attendance/i);
    assert.equal((await Event.findById(event._id)).scheduleVersion, 1);

    const invalid = await call("/api/organizer/events/not-an-id/schedule", {
        method: "PUT", token: tok.organizer,
        body: { festivalDay: 1, venueId: V.hall._id, sessionStart: "09:00", sessionEnd: "10:00", expectedScheduleVersion: 0, judgeIds: [] }
    });
    assert.equal(invalid.status, 400);
    const invalidGet = await call("/api/organizer/events/not-an-id/schedule", { token: tok.organizer });
    assert.equal(invalidGet.status, 400);
});

test("stale version rejected even when requested time is free", async () => {
    const event = await makeEvent();
    await schedule(event, { festivalDay: 3, venueId: V.other._id, sessionStart: "09:00", sessionEnd: "10:00" });
    // Someone else moves it (version 1 -> 2)
    const moved = await schedule(event, {
        festivalDay: 3, venueId: V.other._id, sessionStart: "11:00", sessionEnd: "12:00",
        expectedScheduleVersion: 1
    });
    assert.equal(moved.status, 200);

    const stale = await schedule(event, {
        festivalDay: 3, venueId: V.other._id, sessionStart: "14:00", sessionEnd: "15:00",
        expectedScheduleVersion: 1
    });
    assert.equal(stale.status, 409, JSON.stringify(stale.data));
    assert.match(stale.data.message, /changed/i);
    assert.equal(stale.data.currentSchedule.scheduleVersion, 2);
    assert.equal(new Date(stale.data.currentSchedule.sessionStart).toISOString(),
        new Date("2027-01-12T11:00:00+05:00").toISOString());
    assert.equal(await freshVersion(event), 2);
});

test("simultaneous incompatible reservations: only one succeeds", async () => {
    const a = await makeEvent();
    const b = await makeEvent({ organizer: U.organizer2._id });
    const body = {
        festivalDay: 2, venueId: V.other._id,
        sessionStart: "09:00", sessionEnd: "10:00",
        expectedScheduleVersion: 0, judgeIds: []
    };
    const [ra, rb] = await Promise.all([
        call(`/api/organizer/events/${a._id}/schedule`, { method: "PUT", token: tok.organizer, body }),
        call(`/api/organizer/events/${b._id}/schedule`, { method: "PUT", token: tok.organizer2, body })
    ]);
    const statuses = [ra.status, rb.status].sort();
    assert.deepEqual(statuses, [200, 409], JSON.stringify([ra.data, rb.data]));
    const scheduled = await Event.countDocuments({
        _id: { $in: [a._id, b._id] }, isScheduled: true
    });
    assert.equal(scheduled, 1);
});

test("participant promoted after a move receives schedule notification", async () => {
    // Blocker event occupies p2 on day 3 09:00-10:00
    const blocker = await makeEvent();
    await confirm(blocker, U.p2);
    await schedule(blocker, { festivalDay: 3, venueId: V.lab._id, sessionStart: "09:00", sessionEnd: "10:00" });

    // Target event at same time, capacity 2, one confirmed, p2 waiting
    // (blocked by the clash, so settlement keeps p2 waiting).
    const target = await makeEvent({ capacity: 2 });
    await confirm(target, U.p1);
    const waiting = await EventRegistration.create({
        event: target._id, entryType: "Individual", participant: U.p2._id,
        status: "Waiting", submissionDivision: "A",
        submittedAt: new Date("2027-01-01T09:30:00+05:00")
    });
    const first = await schedule(target, { festivalDay: 3, venueId: V.small._id, sessionStart: "09:00", sessionEnd: "10:00" });
    assert.equal(first.status, 200, JSON.stringify(first.data));
    assert.equal((await EventRegistration.findById(waiting._id)).status, "Waiting");

    // Move target away from the clash: settlement promotes p2.
    const res = await schedule(target, {
        festivalDay: 3, venueId: V.small._id, sessionStart: "11:00", sessionEnd: "12:00",
        expectedScheduleVersion: 1
    });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal((await EventRegistration.findById(waiting._id)).status, "Confirmed");

    const promotedNote = await Notification.findOne({
        event: target._id, entry: waiting._id,
        recipient: U.p2._id, action: "EventRescheduled"
    });
    assert.ok(promotedNote, "promoted participant should get schedule notification");
    assert.ok(await Notification.findOne({
        event: target._id, entry: waiting._id, action: "EntryPromoted"
    }));
});

test("festival dates locked after publication/scheduling; rename still allowed", async () => {
    const changed = await call("/api/festival/config", {
        method: "PUT", token: tok.admin,
        body: { name: "University Technology Festival", startDate: "2027-02-01", endDate: "2027-02-03" }
    });
    assert.equal(changed.status, 409, JSON.stringify(changed.data));

    const renamed = await call("/api/festival/config", {
        method: "PUT", token: tok.admin,
        body: { name: "University Technology Festival", startDate: "2027-01-10", endDate: "2027-01-12" }
    });
    assert.equal(renamed.status, 200, JSON.stringify(renamed.data));
});

test("scheduling options report venue suitability for an event", async () => {
    const comp = await makeEvent({ format: "Competition", capacity: 5 });
    const res = await call(`/api/organizer/events/scheduling-options?eventId=${comp._id}`,
        { token: tok.organizer });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.event.requiredVenueSeats, 20);
    const small = res.data.venues.find((v) => v.code === "SMALL1");
    assert.equal(small.meetsCapacity, false);
    const hall = res.data.venues.find((v) => v.code === "HALL01");
    assert.equal(hall.meetsCapacity, true);
    assert.ok(res.data.judges.length >= 4);

    // Old call without eventId still works
    const plain = await call("/api/organizer/events/scheduling-options", { token: tok.organizer });
    assert.equal(plain.status, 200);
    assert.ok(Array.isArray(plain.data.venues) && Array.isArray(plain.data.judges));
});

test("regression: publish/unpublish and draft scheduling preserved; cancelled cannot publish", async () => {
    const draft = await makeEvent({
        isPublished: false,
        openingTime: new Date("2027-01-10T08:00:00+05:00"),
        closingTime: new Date("2027-01-11T18:00:00+05:00")
    });
    // Existing workflow allows allocating a draft
    const scheduled = await schedule(draft, { festivalDay: 1, venueId: V.lab._id, sessionStart: "16:00", sessionEnd: "17:00" });
    assert.equal(scheduled.status, 200, JSON.stringify(scheduled.data));

    const published = await call(`/api/organizer/events/${draft._id}/publish`,
        { method: "PUT", token: tok.organizer, body: {} });
    assert.equal(published.status, 200, JSON.stringify(published.data));
    const unpublished = await call(`/api/organizer/events/${draft._id}/unpublish`,
        { method: "PUT", token: tok.organizer, body: {} });
    assert.equal(unpublished.status, 200, JSON.stringify(unpublished.data));
    // Allocation retained through unpublish (cannot revert to unscheduled)
    assert.equal((await Event.findById(draft._id)).isScheduled, true);

    const cancelled = await makeEvent({ isCancelled: true, isPublished: false, cancelledAt: new Date() });
    const attempt = await call(`/api/organizer/events/${cancelled._id}/publish`,
        { method: "PUT", token: tok.organizer, body: {} });
    assert.equal(attempt.status, 409);
});
