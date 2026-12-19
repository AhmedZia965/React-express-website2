import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";

process.env.JWT_SECRET = "untested-fixes-secret-at-least-32-chars-long";

const serverModule = await import("../server.js");
const { createApp } = serverModule;
const { default: Festival } = await import("../models/Festival.js");
const { default: User } = await import("../models/User.js");
const { default: Event } = await import("../models/Event.js");
const { default: Venue } = await import("../models/Venue.js");
const { default: EventRegistration } =
    await import("../models/EventRegistration.js");
const { default: Attendance } = await import("../models/Attendance.js");
const { default: CompetitionResult } =
    await import("../models/CompetitionResult.js");
const { default: AuditLog } = await import("../models/AuditLog.js");

const execFileAsync = promisify(execFile);

// Deliberately far from the system clock, so any audit stamped with
// system time instead of festival time is obvious.
const CLOCK = new Date("2027-01-01T10:00:00+05:00");

let replSet, server, base, admin, organizer, otherOrganizer, judge;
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
    return {
        status: response.status,
        data: await response.json(),
        headers: response.headers
    };
};

const tokenFor = (user) =>
    jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET);

const makeUser = async (role = "Participant") => {
    counter += 1;
    const user = await User.create({
        name: `Fixes User ${counter}`,
        email: `fixes-${counter}@test.local`,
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
        code: `FIX${counter}`,
        title: `Fixes Event ${counter}`,
        description: "Test event",
        format: "Workshop",
        capacity: 5,
        fee: 0,
        openingTime: new Date("2027-01-10T09:00:00+05:00"),
        closingTime: new Date("2027-01-11T09:00:00+05:00"),
        organizer: organizer.user._id,
        isPublished: true,
        ...overrides
    });
};

const confirmEntry = async (event, status = "Confirmed") => {
    const participant = await makeUser();
    return EventRegistration.create({
        event: event._id,
        entryType: "Individual",
        participant: participant.user._id,
        status,
        submittedAt: CLOCK,
        confirmedAt: status === "Confirmed" ? CLOCK : null
    });
};

const updateEvent = (event, body, token = organizer.token) =>
    call(`/api/organizer/events/${event._id}`, {
        method: "PUT",
        token,
        body
    });

before(async () => {
    replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: "wiredTiger" }
    });
    await mongoose.connect(replSet.getUri("techfest-fixes"));
    admin = await makeUser("Admin");
    organizer = await makeUser("Organizer");
    otherOrganizer = await makeUser("Organizer");
    judge = await makeUser("Judge");
    server = createApp().listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    server?.close();
    await mongoose.disconnect();
    await replSet?.stop();
});

test("importing server.js does not connect, listen or exit; createApp works", async () => {
    assert.equal(typeof createApp, "function");
    assert.equal(serverModule.app, serverModule.default);
    assert.equal(typeof serverModule.app, "function");

    // A fresh process importing server.js with an unreachable
    // production-style URI must exit promptly, unconnected. If the
    // import listened or connected, this would hang or fail.
    const { stdout } = await execFileAsync(
        process.execPath,
        [
            "--input-type=module",
            "-e",
            `import mongoose from "mongoose";
             const m = await import("./server.js");
             console.log(mongoose.connection.readyState, typeof m.createApp, m.app === m.default);`
        ],
        {
            cwd: new URL("..", import.meta.url).pathname,
            timeout: 15000,
            env: {
                ...process.env,
                MONGODB_URI: "mongodb://127.0.0.1:1/never-connect",
                PORT: "39999"
            }
        }
    );
    assert.equal(stdout.trim(), "0 function true");
});

test("venue creation before festival configuration fails without mutation, then audits use festival clock", async () => {
    const tooEarly = await call("/api/admin/venues", {
        method: "POST",
        token: admin.token,
        body: { code: "EARLY1", name: "Early Hall", capacity: 50 }
    });
    assert.equal(tooEarly.status, 404);
    assert.equal(await Venue.countDocuments({ code: "EARLY1" }), 0);

    await Festival.create({
        name: "University Technology Festival",
        startDate: new Date("2027-01-10T00:00:00+05:00"),
        endDate: new Date("2027-01-12T23:59:59+05:00"),
        festivalClock: CLOCK,
        configuredBy: admin.user._id
    });

    const created = await call("/api/admin/venues", {
        method: "POST",
        token: admin.token,
        body: { code: "FIXHALL", name: "Fixes Hall", capacity: 50 }
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const venueId = created.data.venue._id;

    const updated = await call(`/api/admin/venues/${venueId}`, {
        method: "PUT",
        token: admin.token,
        body: { capacity: 60 }
    });
    assert.equal(updated.status, 200, JSON.stringify(updated.data));

    const deleted = await call(`/api/admin/venues/${venueId}`, {
        method: "DELETE",
        token: admin.token
    });
    assert.equal(deleted.status, 200, JSON.stringify(deleted.data));

    const audits = await AuditLog.find({ entity: venueId }).sort({
        action: 1
    });
    assert.deepEqual(
        audits.map((audit) => audit.action),
        ["VenueCreated", "VenueDeleted", "VenueUpdated"]
    );
    for (const audit of audits) {
        assert.equal(
            audit.occurredAt.getTime(),
            CLOCK.getTime(),
            `${audit.action} must be stamped with the festival clock`
        );
    }
});

test("draft event deletion audit uses festival clock", async () => {
    const draft = await makeEvent({ isPublished: false });
    const deleted = await call(`/api/admin/events/${draft._id}`, {
        method: "DELETE",
        token: admin.token
    });
    assert.equal(deleted.status, 200, JSON.stringify(deleted.data));
    const audit = await AuditLog.findOne({
        action: "DraftEventDeleted",
        entity: draft._id
    });
    assert.ok(audit);
    assert.equal(audit.occurredAt.getTime(), CLOCK.getTime());
});

test("event update: version bump, audit, identical retry and stale rejection", async () => {
    const event = await makeEvent();

    const listed = await call("/api/organizer/events", {
        token: organizer.token
    });
    assert.equal(listed.status, 200);
    assert.equal(listed.headers.get("cache-control"), "no-store");
    const listedEvent = listed.data.events.find(
        (item) => item._id === event._id.toString()
    );
    assert.equal(listedEvent.eventVersion, 0);

    const updated = await updateEvent(event, {
        title: "Renamed Event",
        expectedEventVersion: 0
    });
    assert.equal(updated.status, 200, JSON.stringify(updated.data));
    assert.equal(updated.data.unchanged, false);
    assert.equal(updated.data.event.eventVersion, 1);
    assert.equal(updated.data.event.title, "Renamed Event");

    const audits = await AuditLog.find({
        action: "EventUpdated",
        entity: event._id
    });
    assert.equal(audits.length, 1);
    assert.equal(audits[0].occurredAt.getTime(), CLOCK.getTime());
    assert.equal(audits[0].actor.toString(), organizer.user._id.toString());
    assert.deepEqual(Object.keys(audits[0].before), ["title"]);
    assert.deepEqual(Object.keys(audits[0].after), ["title"]);
    assert.equal(audits[0].after.title, "Renamed Event");

    // Identical retry carrying the previous version replays cleanly.
    const retry = await updateEvent(event, {
        title: "Renamed Event",
        expectedEventVersion: 0
    });
    assert.equal(retry.status, 200, JSON.stringify(retry.data));
    assert.equal(retry.data.unchanged, true);
    assert.equal(retry.data.event.unchanged, true);
    assert.equal(retry.data.event.eventVersion, 1);
    assert.equal(
        await AuditLog.countDocuments({
            action: "EventUpdated",
            entity: event._id
        }),
        1
    );
    assert.equal((await Event.findById(event._id)).eventVersion, 1);

    // A genuine change based on the stale version is rejected with
    // the current event for refresh.
    const stale = await updateEvent(event, {
        title: "Someone Else's Title",
        expectedEventVersion: 0
    });
    assert.equal(stale.status, 409);
    assert.equal(stale.data.code, "STALE_EVENT_VERSION");
    assert.equal(stale.data.currentEvent.eventVersion, 1);
    assert.equal(stale.data.currentEvent.title, "Renamed Event");
    assert.equal((await Event.findById(event._id)).title, "Renamed Event");

    const invalidVersion = await updateEvent(event, {
        title: "Nope",
        expectedEventVersion: -1
    });
    assert.equal(invalidVersion.status, 400);

    const empty = await updateEvent(event, { expectedEventVersion: 1 });
    assert.equal(empty.status, 400);

    const invalidId = await call("/api/organizer/events/not-an-id", {
        method: "PUT",
        token: organizer.token,
        body: { title: "Nope" }
    });
    assert.equal(invalidId.status, 400);

    const foreign = await updateEvent(
        event,
        { title: "Hijack" },
        otherOrganizer.token
    );
    assert.equal(foreign.status, 404);
});

test("capacity cannot drop below confirmed entries; format locked once entries exist", async () => {
    const event = await makeEvent({ capacity: 5 });
    await confirmEntry(event);
    await confirmEntry(event);
    await confirmEntry(event);
    await confirmEntry(event, "Waiting");

    const tooLow = await updateEvent(event, {
        capacity: 2,
        expectedEventVersion: 0
    });
    assert.equal(tooLow.status, 409, JSON.stringify(tooLow.data));
    assert.equal(tooLow.data.code, "CAPACITY_BELOW_CONFIRMED");
    assert.equal(tooLow.data.confirmedCount, 3);
    assert.equal((await Event.findById(event._id)).capacity, 5);

    // Exactly the confirmed count is allowed (waiting entries do not
    // count against capacity).
    const exact = await updateEvent(event, {
        capacity: 3,
        expectedEventVersion: 0
    });
    assert.equal(exact.status, 200, JSON.stringify(exact.data));
    assert.equal(exact.data.event.capacity, 3);
    assert.equal(exact.data.event.eventVersion, 1);

    const formatChange = await updateEvent(event, {
        format: "Competition",
        expectedEventVersion: 1
    });
    assert.equal(formatChange.status, 400);
    assert.equal(formatChange.data.code, "FORMAT_LOCKED");
    assert.equal((await Event.findById(event._id)).format, "Workshop");
});

test("results publication and opened/finalized attendance lock event edits", async () => {
    const published = await makeEvent({ format: "Competition" });
    await CompetitionResult.create({
        event: published._id,
        eventCode: published.code,
        eventTitle: published.title,
        version: 1,
        firstPublishedAt: CLOCK,
        publishedAt: CLOCK,
        publishedBy: organizer.user._id,
        rankings: [],
        excludedTeams: []
    });
    const afterResults = await updateEvent(published, {
        title: "Too Late",
        expectedEventVersion: 0
    });
    assert.equal(afterResults.status, 409);
    assert.equal(afterResults.data.code, "RESULTS_PUBLISHED");

    const venue = await Venue.create({
        code: "ATTHALL",
        name: "Attendance Hall",
        capacity: 100
    });
    const seedAttendance = (event, isFinalized) =>
        Attendance.create({
            event: event._id,
            eventCode: event.code,
            eventTitle: event.title,
            eventFormat: event.format,
            openedBy: organizer.user._id,
            openedAt: CLOCK,
            isFinalized,
            finalizedBy: isFinalized ? organizer.user._id : null,
            finalizedAt: isFinalized ? CLOCK : null,
            scheduleSnapshot: {
                festivalDay: 1,
                venue: venue._id,
                venueCode: venue.code,
                venueName: venue.name,
                sessionStart: new Date("2027-01-10T09:00:00+05:00"),
                sessionEnd: new Date("2027-01-10T10:00:00+05:00"),
                scheduleVersion: 1,
                assignedJudges: []
            },
            entries: []
        });

    const opened = await makeEvent();
    await seedAttendance(opened, false);
    const afterOpen = await updateEvent(opened, {
        description: "Too late",
        expectedEventVersion: 0
    });
    assert.equal(afterOpen.status, 409);
    assert.equal(afterOpen.data.code, "ATTENDANCE_OPENED");

    const finalized = await makeEvent();
    await seedAttendance(finalized, true);
    const afterFinal = await updateEvent(finalized, {
        description: "Too late",
        expectedEventVersion: 0
    });
    assert.equal(afterFinal.status, 409);
    assert.equal(afterFinal.data.code, "ATTENDANCE_FINALIZED");
});

test("attendance and evaluation versions are mandatory", async () => {
    const event = await makeEvent();
    const registrationId = new mongoose.Types.ObjectId();
    const participantId = new mongoose.Types.ObjectId();

    const saveMissing = await call(
        `/api/organizer/events/${event._id}/attendance`,
        {
            method: "PUT",
            token: organizer.token,
            body: {
                updates: [
                    {
                        registrationId: registrationId.toString(),
                        participantId: participantId.toString(),
                        status: "Present"
                    }
                ]
            }
        }
    );
    assert.equal(saveMissing.status, 400);
    assert.match(saveMissing.data.message, /expectedAttendanceVersion/);

    const finalizeMissing = await call(
        `/api/organizer/events/${event._id}/attendance/finalize`,
        { method: "PUT", token: organizer.token, body: {} }
    );
    assert.equal(finalizeMissing.status, 400);
    assert.match(finalizeMissing.data.message, /expectedAttendanceVersion/);

    const draftMissing = await call(
        `/api/judge/competitions/${event._id}/teams/${registrationId}/draft`,
        {
            method: "PUT",
            token: judge.token,
            body: { scores: { design: 10 } }
        }
    );
    assert.equal(draftMissing.status, 400);
    assert.equal(draftMissing.data.code, "INVALID_VERSION");

    const submitMissing = await call(
        `/api/judge/competitions/${event._id}/teams/${registrationId}/submit`,
        {
            method: "POST",
            token: judge.token,
            body: { scores: { design: 10, execution: 10, impact: 10 } }
        }
    );
    assert.equal(submitMissing.status, 400);
    assert.equal(submitMissing.data.code, "INVALID_VERSION");
});

test("tokens signed with another algorithm are rejected", async () => {
    const foreignAlg = jwt.sign(
        { id: organizer.user._id, role: "Organizer" },
        process.env.JWT_SECRET,
        { algorithm: "HS384" }
    );
    const response = await call("/api/organizer/events", {
        token: foreignAlg
    });
    assert.equal(response.status, 401);
});
