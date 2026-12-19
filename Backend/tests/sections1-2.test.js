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
const { default: EventCancellation } = await import("../models/EventCancellation.js");

let replSet;
let server;
let base;
let adminToken;
let participantToken;
let organizerToken;
const ids = {};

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

before(async () => {
    replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: "wiredTiger" }
    });
    await mongoose.connect(replSet.getUri("techfest-test"));

    const admin = await User.create({
        name: "Admin", email: "admin@test.local",
        password: "test-password-1", role: "Admin"
    });
    const organizer = await User.create({
        name: "Organizer", email: "organizer@test.local",
        password: "test-password-1", role: "Organizer"
    });
    const participant = await User.create({
        name: "Participant", email: "participant@test.local",
        password: "test-password-1", role: "Participant",
        university: "Test University", division: "B"
    });
    adminToken = tokenFor(admin);
    organizerToken = tokenFor(organizer);
    participantToken = tokenFor(participant);
    ids.participant = participant._id;

    // Festival clock sits inside the registration window.
    await Festival.create({
        name: "University Technology Festival",
        startDate: new Date("2027-01-10T00:00:00+05:00"),
        endDate: new Date("2027-01-12T23:59:59+05:00"),
        festivalClock: new Date("2027-01-01T10:00:00+05:00"),
        configuredBy: admin._id
    });

    const hall = await Venue.create({ code: "HALL01", name: "Main Hall", capacity: 200 });
    const lab = await Venue.create({ code: "LAB01", name: "Computer Lab 1", capacity: 30 });
    const empty = await Venue.create({ code: "GYM01", name: "Gymnasium", capacity: 100 });
    ids.hall = hall._id; ids.lab = lab._id; ids.emptyVenue = empty._id;

    const window = {
        openingTime: new Date("2026-12-25T09:00:00+05:00"),
        closingTime: new Date("2027-01-05T18:00:00+05:00"),
        organizer: organizer._id,
        isPublished: true
    };

    const workshop = await Event.create({
        ...window, code: "WS01", title: "Data Structures", description: "Workshop",
        format: "Workshop", capacity: 20, fee: 1000,
        festivalDay: 1, venue: hall._id, isScheduled: true,
        sessionStart: new Date("2027-01-10T09:00:00+05:00"),
        sessionEnd: new Date("2027-01-10T10:30:00+05:00")
    });
    const competition = await Event.create({
        ...window, code: "CP01", title: "Programming Competition", description: "Competition",
        format: "Competition", capacity: 10, fee: 2000,
        festivalDay: 1, venue: lab._id, isScheduled: true,
        sessionStart: new Date("2027-01-10T11:00:00+05:00"),
        sessionEnd: new Date("2027-01-10T12:30:00+05:00")
    });
    const unscheduled = await Event.create({
        ...window, code: "AI01", title: "AI Workshop", description: "Unscheduled",
        format: "Workshop", capacity: 15, fee: 500
    });
    const cancelled = await Event.create({
        ...window, code: "OLD01", title: "Cancelled Talk", description: "Was scheduled",
        format: "Workshop", capacity: 10, fee: 0,
        isCancelled: true, cancelledAt: new Date("2026-12-30T10:00:00+05:00")
    });
    await EventCancellation.create({
        event: cancelled._id, eventCode: "OLD01", eventTitle: "Cancelled Talk",
        description: "Was scheduled", format: "Workshop",
        reason: "Speaker unavailable", cancelledBy: admin._id,
        cancelledAt: new Date("2026-12-30T10:00:00+05:00"),
        scheduleSnapshot: {
            festivalDay: "2", venue: hall._id, venueCode: "HALL01",
            venueName: "Main Hall",
            sessionStart: new Date("2027-01-11T09:00:00+05:00"),
            sessionEnd: new Date("2027-01-11T10:00:00+05:00"),
            scheduleVersion: 1
        },
        affectedEntries: 0
    });
    // Unpublished events must stay invisible publicly.
    await Event.create({
        ...window, code: "DRAFT1", title: "Secret Draft", description: "Draft",
        format: "Workshop", capacity: 5, fee: 0, isPublished: false
    });

    ids.workshop = workshop._id;
    ids.competition = competition._id;
    ids.unscheduled = unscheduled._id;
    ids.cancelled = cancelled._id;

    // One confirmed workshop entrant and one confirmed competition team.
    await EventRegistration.create({
        event: workshop._id, entryType: "Individual",
        participant: participant._id, status: "Confirmed",
        submittedAt: new Date("2027-01-01T09:00:00+05:00")
    });
    await EventRegistration.create({
        event: competition._id, entryType: "Team",
        participant: participant._id, captain: participant._id,
        members: [{ participant: participant._id, division: "B" }],
        status: "Confirmed",
        submittedAt: new Date("2027-01-01T09:05:00+05:00")
    });

    server = createApp().listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    server?.close();
    await mongoose.disconnect();
    await replSet?.stop();
});

// ---------- Section 1: public programme ----------

test("visitors browse the programme without login, chronologically, with labelled remaining places", async () => {
    const { status, data } = await call("/api/events");
    assert.equal(status, 200);
    const codes = data.events.map((e) => e.code);
    assert.deepEqual(codes, ["WS01", "CP01", "AI01", "OLD01"]);
    assert.ok(!codes.includes("DRAFT1"));

    const [workshop, competition, unscheduled, cancelled] = data.events;
    assert.equal(workshop.remainingPlaces, 19);
    assert.equal(workshop.remainingPlacesLabel, "19 participant places remaining");
    assert.equal(workshop.vacancies, 19); // original field preserved
    assert.equal(competition.remainingPlaces, 9);
    assert.equal(competition.remainingPlacesLabel, "9 team places remaining");
    assert.equal(competition.requiredVenueSeats, 40);
    assert.equal(unscheduled.scheduleStatus, "Unscheduled");
    assert.equal(unscheduled.isRegistrable, true);
    assert.equal(cancelled.scheduleStatus, "Cancelled");
    assert.equal(cancelled.state, "Cancelled");
    assert.equal(cancelled.isRegistrable, false);
    assert.equal(cancelled.remainingPlaces, 0);
    assert.equal(cancelled.cancellation.reason, "Speaker unavailable");
    // No private roster data anywhere in the public payload.
    assert.ok(!JSON.stringify(data).includes("participant@test.local"));
    assert.equal(data.programme.days.length, 3);
    assert.equal(data.programme.days[0].venues.length, 2);
    assert.equal(data.programme.unscheduledEvents.length, 1);
    assert.equal(data.programme.cancelledEvents.length, 1);
});

test("day/venue filters narrow scheduled events but keep unscheduled and cancelled visible", async () => {
    const byDay = await call("/api/events?day=2");
    assert.equal(byDay.status, 200);
    assert.equal(byDay.data.programme.days.length, 1);
    assert.equal(byDay.data.programme.scheduledEvents.length, 0);
    assert.deepEqual(byDay.data.programme.unscheduledEvents.map((e) => e.code), ["AI01"]);
    assert.deepEqual(byDay.data.programme.cancelledEvents.map((e) => e.code), ["OLD01"]);
    assert.ok(byDay.data.filters.note);

    const byVenue = await call("/api/events?venue=LAB01");
    assert.deepEqual(byVenue.data.programme.scheduledEvents.map((e) => e.code), ["CP01"]);
    assert.equal(byVenue.data.programme.unscheduledEvents.length, 1);

    const invalid = await call("/api/events?day=9");
    assert.equal(invalid.status, 400);
});

test("public venues and festival endpoints need no login", async () => {
    const venues = await call("/api/events/venues");
    assert.equal(venues.status, 200);
    assert.deepEqual(venues.data.venues.map((v) => v.code), ["GYM01", "HALL01", "LAB01"]);

    const festival = await call("/api/public/festival");
    assert.equal(festival.status, 200);
    assert.equal(festival.data.festival.days.length, 3);
});

test("event details and cancellation record are public and accurate", async () => {
    const details = await call(`/api/events/${ids.cancelled}`);
    assert.equal(details.status, 200);
    assert.equal(details.data.event.scheduleStatus, "Cancelled");
    assert.equal(details.data.event.isRegistrable, false);
    assert.equal(details.data.event.cancellation.previousSchedule.venueCode, "HALL01");

    const record = await call(`/api/events/${ids.cancelled}/cancellation`);
    assert.equal(record.status, 200);
    assert.equal(record.data.cancellation.reason, "Speaker unavailable");

    const notCancelled = await call(`/api/events/${ids.workshop}/cancellation`);
    assert.equal(notCancelled.status, 404);
});

test("cancelled events cannot be registered for; unscheduled open events still can", async () => {
    const cancelledAttempt = await call("/api/participant/registrations", {
        method: "POST", token: participantToken, body: { eventId: ids.cancelled }
    });
    assert.notEqual(cancelledAttempt.status, 201);
    assert.match(cancelledAttempt.data.message, /cancelled/i);

    const unscheduledAttempt = await call("/api/participant/registrations", {
        method: "POST", token: participantToken, body: { eventId: ids.unscheduled }
    });
    assert.ok([200, 201].includes(unscheduledAttempt.status),
        `expected registration to succeed, got ${unscheduledAttempt.status}: ${JSON.stringify(unscheduledAttempt.data)}`);
});

// ---------- Section 2: venues ----------

test("admin venue list shows allocations, required seats and minimum capacity", async () => {
    const { status, data } = await call("/api/admin/venues", { token: adminToken });
    assert.equal(status, 200);
    const lab = data.venues.find((v) => v.code === "LAB01");
    assert.equal(lab.capacity, 30); // original field preserved
    assert.equal(lab.allocations.length, 1);
    assert.equal(lab.allocations[0].eventCode, "CP01");
    assert.equal(lab.allocations[0].requiredSeats, 40); // 10 teams x 4
    assert.equal(lab.minimumCapacity, 40);

    const forbidden = await call("/api/admin/venues", { token: participantToken });
    assert.equal(forbidden.status, 403);
    const anonymous = await call("/api/admin/venues");
    assert.equal(anonymous.status, 401);
});

test("venue creation enforces unique code and positive whole-number capacity", async () => {
    const duplicate = await call("/api/admin/venues", {
        method: "POST", token: adminToken,
        body: { code: "hall01", name: "Duplicate Hall", capacity: 50 }
    });
    assert.equal(duplicate.status, 409);

    const invalid = await call("/api/admin/venues", {
        method: "POST", token: adminToken,
        body: { code: "NEW01", name: "New Venue", capacity: 0 }
    });
    assert.equal(invalid.status, 400);

    const created = await call("/api/admin/venues", {
        method: "POST", token: adminToken,
        body: { code: "new01", name: "New Venue", capacity: 60 }
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.venue.code, "NEW01");
});

test("capacity cannot be set below existing allocations; valid changes succeed", async () => {
    // Lab currently 30 but its competition needs 40 seats: even an
    // increase to 35 must be rejected, and a reduction of the hall
    // below its 20-seat workshop must be rejected.
    const stillTooSmall = await call(`/api/admin/venues/${ids.lab}`, {
        method: "PUT", token: adminToken, body: { capacity: 35 }
    });
    assert.equal(stillTooSmall.status, 409);
    assert.equal(stillTooSmall.data.affectedEvents[0].eventCode, "CP01");
    assert.equal(stillTooSmall.data.affectedEvents[0].requiredSeats, 40);

    const reduction = await call(`/api/admin/venues/${ids.hall}`, {
        method: "PUT", token: adminToken, body: { capacity: 10 }
    });
    assert.equal(reduction.status, 409);

    const ok = await call(`/api/admin/venues/${ids.lab}`, {
        method: "PUT", token: adminToken, body: { capacity: 40 }
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.venue.capacity, 40);
});

test("allocated venues cannot be deleted; unallocated venues can", async () => {
    const blocked = await call(`/api/admin/venues/${ids.hall}`, {
        method: "DELETE", token: adminToken
    });
    assert.equal(blocked.status, 409);
    assert.ok(blocked.data.affectedEvents.length > 0);

    const deleted = await call(`/api/admin/venues/${ids.emptyVenue}`, {
        method: "DELETE", token: adminToken
    });
    assert.equal(deleted.status, 200);
});

// ---------- Regression: adjacent old flows ----------

test("old flows still work: home, login route shape, organizer/participant auth gates", async () => {
    const home = await call("/api/events/home");
    assert.equal(home.status, 200);
    assert.equal(home.data.home.totalPublishedEvents, 3); // cancelled excluded
    assert.ok(home.data.home.nextDeadlines.every((e) => e.code !== "OLD01"));

    const organizerEvents = await call("/api/organizer/events", { token: organizerToken });
    assert.equal(organizerEvents.status, 200);

    const participantProfile = await call("/api/participant/profile", { token: participantToken });
    assert.equal(participantProfile.status, 200);

    const wrongRole = await call("/api/organizer/events", { token: participantToken });
    assert.equal(wrongRole.status, 403);
});
