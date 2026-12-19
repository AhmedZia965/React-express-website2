import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";

process.env.JWT_SECRET = "section4-test-secret";

const { createApp } = await import("../server.js");
const { default: Festival } = await import("../models/Festival.js");
const { default: User } = await import("../models/User.js");
const { default: Venue } = await import("../models/Venue.js");
const { default: Event } = await import("../models/Event.js");
const { default: EventRegistration } = await import("../models/EventRegistration.js");
const { default: TeamInvitation } = await import("../models/TeamInvitation.js");
const { default: Notification } = await import("../models/Notification.js");
const { default: Invoice } = await import("../models/Invoice.js");

let replSet, server, base, organizer, venue;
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

const tokenFor = (user) =>
    jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET);

const makeUser = async (role = "Participant", division = "B") => {
    counter += 1;
    const user = await User.create({
        name: `User ${counter}`,
        email: `user${counter}@test.local`,
        password: "password123",
        role,
        ...(role === "Participant" ? { university: "U", division } : {})
    });
    return { user, token: tokenFor(user) };
};

const makeEvent = async (overrides = {}) => {
    counter += 1;
    return Event.create({
        code: `S4E${String(counter).padStart(3, "0")}`,
        title: `Event ${counter}`,
        description: "Test event",
        format: "Workshop",
        capacity: 10,
        fee: 100,
        openingTime: new Date("2026-12-25T09:00:00+05:00"),
        closingTime: new Date("2027-01-05T18:00:00+05:00"),
        organizer: organizer._id,
        isPublished: true,
        ...overrides
    });
};

// Directly allocate a session (Section 3 scheduling is covered there).
const scheduled = (event, day, start, end) =>
    Event.findByIdAndUpdate(
        event._id,
        {
            isScheduled: true,
            festivalDay: day,
            venue: venue._id,
            sessionStart: new Date(`2027-01-${9 + day}T${start}:00+05:00`),
            sessionEnd: new Date(`2027-01-${9 + day}T${end}:00+05:00`)
        },
        { new: true }
    );

const entry = (event, participant, overrides = {}) =>
    EventRegistration.create({
        event: event._id,
        entryType: "Individual",
        participant: participant._id ?? participant,
        status: "Confirmed",
        submissionDivision: participant.division ?? "B",
        submittedAt: new Date("2027-01-01T09:00:00+05:00"),
        confirmedAt: new Date("2027-01-01T09:00:00+05:00"),
        ...overrides
    });

const teamEntry = (event, captain, members, overrides = {}) =>
    EventRegistration.create({
        event: event._id,
        entryType: "Team",
        teamName: `Team ${Math.random().toString(36).slice(2, 8)}`,
        participant: captain._id,
        captain: captain._id,
        originalCaptain: captain._id,
        members: members.map((member) => ({
            participant: member._id,
            division: member.division
        })),
        originalMembers: members.map((member) => ({
            participant: member._id,
            division: member.division
        })),
        status: "Confirmed",
        rosterLocked: true,
        submissionDivision: captain.division,
        submittedAt: new Date("2027-01-01T09:00:00+05:00"),
        confirmedAt: new Date("2027-01-01T09:00:00+05:00"),
        ...overrides
    });

const register = (event, token) =>
    call("/api/participant/registrations", {
        method: "POST",
        token,
        body: { eventId: event._id }
    });

const myRegistrations = (token) =>
    call("/api/participant/registrations", { token });

const giveConfirmed = async (participant, count) => {
    for (let i = 0; i < count; i += 1) {
        await entry(await makeEvent(), participant);
    }
};

// Captain creates a draft team and the member accepts the invitation.
const draftTeam = async (competition, captain, member) => {
    const created = await call("/api/participant/teams", {
        method: "POST",
        token: captain.token,
        body: { eventId: competition._id, teamName: `Draft ${counter}` }
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const teamId = created.data.team.teamId;

    const invited = await call(`/api/participant/teams/${teamId}/invitations`, {
        method: "POST",
        token: captain.token,
        body: { email: member.user.email }
    });
    assert.equal(invited.status, 201, JSON.stringify(invited.data));

    const responded = await call(
        `/api/participant/invitations/${invited.data.invitation._id}/respond`,
        { method: "PUT", token: member.token, body: { action: "Accept" } }
    );
    assert.equal(responded.status, 200, JSON.stringify(responded.data));
    return teamId;
};

const submitTeam = (teamId, token) =>
    call(`/api/participant/teams/${teamId}/submit`, { method: "POST", token });

before(async () => {
    replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: "wiredTiger" }
    });
    await mongoose.connect(replSet.getUri("techfest-test4"));

    const admin = await makeUser("Admin");
    organizer = (await makeUser("Organizer")).user;

    await Festival.create({
        name: "University Technology Festival",
        startDate: new Date("2027-01-10T00:00:00+05:00"),
        endDate: new Date("2027-01-12T23:59:59+05:00"),
        festivalClock: new Date("2027-01-01T10:00:00+05:00"),
        configuredBy: admin.user._id
    });

    venue = await Venue.create({ code: "HALL01", name: "Main Hall", capacity: 200 });

    server = createApp().listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    server?.close();
    await mongoose.disconnect();
    await replSet?.stop();
});

test("grouped schedule: ordering, categories, queue positions, PKT times, allowance", async () => {
    const me = await makeUser("Participant", "B");
    const other = await makeUser("Participant", "A");

    // Confirmed sessions, created out of order; same-start tie by code.
    const day2 = await scheduled(await makeEvent({ code: "SCDAY2" }), 2, "11:00", "12:00");
    const tieB = await scheduled(await makeEvent({ code: "SCSB" }), 1, "09:30", "10:30");
    const tieA = await scheduled(await makeEvent({ code: "SCSA" }), 1, "09:30", "10:00");
    await entry(day2, me.user);
    await entry(tieB, me.user);
    await entry(tieA, me.user);

    // Unscheduled commitments ordered by closing time, then code.
    const unsLate = await makeEvent({
        code: "UNSB",
        closingTime: new Date("2027-01-06T18:00:00+05:00")
    });
    const unsEarly = await makeEvent({
        code: "UNSA",
        closingTime: new Date("2027-01-04T18:00:00+05:00")
    });
    await entry(unsLate, me.user);
    await entry(unsEarly, me.user);

    // Waiting: division B (me, latest) jumps ahead of earlier A and C.
    const queueEvent = await makeEvent({ code: "WAITQ", capacity: 1 });
    await entry(queueEvent, other.user);
    await entry(queueEvent, (await makeUser("Participant", "A")).user, {
        status: "Waiting", confirmedAt: null,
        submittedAt: new Date("2027-01-01T08:00:00+05:00"), submissionSequence: 1
    });
    await entry(queueEvent, (await makeUser("Participant", "C")).user, {
        status: "Waiting", confirmedAt: null,
        submittedAt: new Date("2027-01-01T08:05:00+05:00"), submissionSequence: 2
    });
    await entry(queueEvent, me.user, {
        status: "Waiting", confirmedAt: null,
        submittedAt: new Date("2027-01-01T09:55:00+05:00"), submissionSequence: 3
    });

    // Second queue where an A entry is ahead of me (also B? no: A < B
    // priority, so use a B entry ahead of my second entry instead).
    const queue2 = await makeEvent({ code: "WAITR", capacity: 1 });
    await entry(queue2, other.user);
    await entry(queue2, (await makeUser("Participant", "B")).user, {
        status: "Waiting", confirmedAt: null,
        submittedAt: new Date("2027-01-01T08:00:00+05:00"), submissionSequence: 1
    });
    await entry(queue2, me.user, {
        status: "Waiting", confirmedAt: null,
        submittedAt: new Date("2027-01-01T09:00:00+05:00"), submissionSequence: 2
    });

    // Other entries: draft, withdrawn, and confirmed on a cancelled
    // (previously scheduled) event.
    const comp = await makeEvent({ format: "Competition" });
    await teamEntry(comp, me.user, [me.user], {
        status: "Draft", rosterLocked: false, confirmedAt: null
    });
    await entry(await makeEvent(), me.user, {
        status: "Withdrawn", withdrawnAt: new Date("2027-01-01T09:30:00+05:00")
    });
    const cancelled = await scheduled(
        await makeEvent({
            code: "CANX",
            isCancelled: true,
            cancelledAt: new Date("2027-01-01T09:45:00+05:00")
        }),
        1, "13:00", "14:00"
    );
    await entry(cancelled, me.user);

    const res = await myRegistrations(me.token);
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.success, true);
    assert.equal(res.data.count, res.data.registrations.length);
    assert.equal(res.data.count, 10);

    // Allowance: 3 sessions + 2 unscheduled = 5; cancelled excluded.
    assert.deepEqual(
        {
            maximum: res.data.allowance.maximum,
            confirmed: res.data.allowance.confirmed,
            remaining: res.data.allowance.remaining
        },
        { maximum: 5, confirmed: 5, remaining: 0 }
    );
    assert.equal(res.data.schedule.allowance.used, 5);
    assert.equal(res.data.schedule.allowance.limit, 5);

    const { schedule } = res.data;
    assert.deepEqual(
        schedule.confirmedSessions.map((r) => r.event.code),
        ["SCSA", "SCSB", "SCDAY2"]
    );
    assert.deepEqual(
        schedule.unscheduledCommitments.map((r) => r.event.code),
        ["UNSA", "UNSB"]
    );
    assert.deepEqual(
        schedule.waitingEntries.map((r) => [r.event.code, r.queuePosition]),
        [["WAITQ", 1], ["WAITR", 2]]
    );
    assert.equal(schedule.otherEntries.length, 3);
    assert.deepEqual(
        schedule.otherEntries.map((r) => r.scheduleCategory).sort(),
        ["cancelled", "other", "other"]
    );
    assert.ok(
        ![...schedule.confirmedSessions, ...schedule.unscheduledCommitments]
            .some((r) => r.event.code === "CANX")
    );

    // Enrichment details and preserved original fields.
    const session = schedule.confirmedSessions[0];
    assert.equal(session.scheduleCategory, "confirmed-session");
    assert.equal(session.queuePosition, null);
    assert.equal(session.event.sessionStartTime, "09:30");
    assert.equal(session.event.sessionEndTime, "10:00");
    assert.equal(
        new Date(session.event.sessionStart).toISOString(),
        new Date("2027-01-10T09:30:00+05:00").toISOString()
    );
    assert.equal(session.event.festivalDay, 1);
    assert.equal(session.event.day, 1);
    assert.equal(session.event.venue.code, "HALL01");
    assert.equal(session.event.scheduleStatus, "Scheduled");
    assert.equal(session.event.isCancelled, false);
    assert.equal(session.status, "Confirmed");
    assert.equal(session.participant.email, me.user.email);

    const unscheduled = schedule.unscheduledCommitments[0];
    assert.equal(unscheduled.scheduleCategory, "unscheduled-commitment");
    assert.equal(unscheduled.event.sessionStartTime, null);
    assert.equal(unscheduled.event.sessionEndTime, null);
    assert.equal(unscheduled.event.scheduleStatus, "Unscheduled");

    const waiting = schedule.waitingEntries[0];
    assert.equal(waiting.scheduleCategory, "waiting");
    assert.equal(waiting.queueDivision, "B");
    assert.equal(waiting.submissionDivision, "B");

    const cancelledEntry = schedule.otherEntries.find(
        (r) => r.event.code === "CANX"
    );
    assert.equal(cancelledEntry.event.isCancelled, true);
    assert.equal(cancelledEntry.event.scheduleStatus, "Cancelled");
});

test("unscheduled published workshop is registrable; invoice and notification issued", async () => {
    const me = await makeUser("Participant", "A");
    const event = await makeEvent();
    assert.equal(event.isScheduled, false);

    const res = await register(event, me.token);
    assert.equal(res.status, 201, JSON.stringify(res.data));
    assert.equal(res.data.registration.status, "Confirmed");

    const invoice = await Invoice.findOne({ entry: res.data.registration.registrationId });
    assert.ok(invoice);
    assert.equal(invoice.eventCode, event.code);
    const note = await Notification.findOne({
        entry: res.data.registration.registrationId, action: "EntryConfirmed"
    });
    assert.ok(note);
    assert.equal(note.recipient.toString(), me.user._id.toString());
});

test("schedule conflict blocks workshop confirmation but not queueing when full", async () => {
    const me = await makeUser("Participant", "B");
    const blocker = await scheduled(await makeEvent(), 1, "09:00", "10:00");
    await entry(blocker, me.user);

    const vacant = await scheduled(await makeEvent(), 1, "09:30", "10:30");
    const blocked = await register(vacant, me.token);
    assert.equal(blocked.status, 400, JSON.stringify(blocked.data));
    assert.match(blocked.data.message, /overlapping/i);
    assert.equal(
        await EventRegistration.countDocuments({ event: vacant._id, participant: me.user._id }),
        0
    );

    const full = await scheduled(await makeEvent({ capacity: 1 }), 1, "09:30", "10:30");
    await entry(full, (await makeUser()).user);
    const queued = await register(full, me.token);
    assert.equal(queued.status, 201, JSON.stringify(queued.data));
    assert.equal(queued.data.registration.status, "Waiting");
});

test("allowance of 5 blocks a vacant confirmation but not queueing when full", async () => {
    const me = await makeUser("Participant", "C");
    await giveConfirmed(me.user, 5);

    const vacant = await register(await makeEvent(), me.token);
    assert.equal(vacant.status, 400, JSON.stringify(vacant.data));
    assert.match(vacant.data.message, /maximum of 5/);

    const full = await makeEvent({ capacity: 1 });
    await entry(full, (await makeUser()).user);
    const queued = await register(full, me.token);
    assert.equal(queued.status, 201, JSON.stringify(queued.data));
    assert.equal(queued.data.registration.status, "Waiting");
});

test("member schedule conflict blocks team confirmation; team queues when full, then promotes", async () => {
    const captain = await makeUser("Participant", "B");
    const member = await makeUser("Participant", "A");
    const blocker = await scheduled(await makeEvent(), 1, "09:00", "10:00");
    await entry(blocker, member.user);

    const competition = await scheduled(
        await makeEvent({ format: "Competition", capacity: 2 }), 1, "09:30", "10:30"
    );
    const teamId = await draftTeam(competition, captain, member);

    const blocked = await submitTeam(teamId, captain.token);
    assert.equal(blocked.status, 400, JSON.stringify(blocked.data));
    assert.match(blocked.data.message, /overlapping/i);
    assert.equal((await EventRegistration.findById(teamId)).status, "Draft");

    // Fill both team places: submission now queues despite the clash.
    const holders = [];
    for (let i = 0; i < 2; i += 1) {
        const holderCaptain = await makeUser("Participant", "C");
        const holderMember = await makeUser("Participant", "C");
        holders.push({
            captain: holderCaptain,
            entry: await teamEntry(competition, holderCaptain.user, [
                holderCaptain.user, holderMember.user
            ])
        });
    }
    const queued = await submitTeam(teamId, captain.token);
    assert.equal(queued.status, 200, JSON.stringify(queued.data));
    assert.equal(queued.data.entry.status, "Waiting");

    // Member leaves the clash behind, then a holder withdraws:
    // settlement promotes the team with invoice + notifications.
    const blockerEntry = await EventRegistration.findOne({
        event: blocker._id, participant: member.user._id
    });
    const left = await call(
        `/api/participant/registrations/${blockerEntry._id}/withdraw`,
        { method: "PUT", token: member.token }
    );
    assert.equal(left.status, 200, JSON.stringify(left.data));
    assert.equal((await EventRegistration.findById(teamId)).status, "Waiting");

    const withdrawn = await call(
        `/api/participant/registrations/${holders[0].entry._id}/withdraw`,
        { method: "PUT", token: holders[0].captain.token }
    );
    assert.equal(withdrawn.status, 200, JSON.stringify(withdrawn.data));

    const promoted = await EventRegistration.findById(teamId);
    assert.equal(promoted.status, "Confirmed");
    assert.equal(promoted.rosterLocked, true);
    const invoice = await Invoice.findOne({ entry: teamId });
    assert.ok(invoice);
    assert.equal(invoice.participants.length, 2);
    assert.equal(
        await Notification.countDocuments({ entry: teamId, action: "EntryPromoted" }),
        2
    );
});

test("a team member at the allowance limit blocks team confirmation", async () => {
    const captain = await makeUser("Participant", "B");
    const member = await makeUser("Participant", "A");
    await giveConfirmed(member.user, 5);

    const competition = await makeEvent({ format: "Competition", capacity: 2 });
    const teamId = await draftTeam(competition, captain, member);

    const res = await submitTeam(teamId, captain.token);
    assert.equal(res.status, 400, JSON.stringify(res.data));
    assert.match(res.data.message, /maximum of 5/);
    assert.equal((await EventRegistration.findById(teamId)).status, "Draft");
});

test("cancelled, unpublished and out-of-window guards on registration paths", async () => {
    const me = await makeUser("Participant", "B");

    const cancelledWorkshop = await makeEvent({
        isCancelled: true, cancelledAt: new Date()
    });
    assert.equal((await register(cancelledWorkshop, me.token)).status, 400);

    const unpublished = await makeEvent({ isPublished: false });
    assert.equal((await register(unpublished, me.token)).status, 400);

    const notOpen = await makeEvent({
        openingTime: new Date("2027-01-02T09:00:00+05:00"),
        closingTime: new Date("2027-01-05T18:00:00+05:00")
    });
    const early = await register(notOpen, me.token);
    assert.equal(early.status, 400);
    assert.match(early.data.message, /not opened/i);

    const closed = await makeEvent({
        openingTime: new Date("2026-12-25T09:00:00+05:00"),
        closingTime: new Date("2026-12-31T18:00:00+05:00")
    });
    const late = await register(closed, me.token);
    assert.equal(late.status, 400);
    assert.match(late.data.message, /closed/i);

    // Team creation guards.
    for (const competition of [
        await makeEvent({ format: "Competition", isCancelled: true, cancelledAt: new Date() }),
        await makeEvent({ format: "Competition", isPublished: false }),
        await makeEvent({
            format: "Competition",
            openingTime: new Date("2027-01-02T09:00:00+05:00")
        })
    ]) {
        const res = await call("/api/participant/teams", {
            method: "POST", token: me.token,
            body: { eventId: competition._id, teamName: "Guard Team" }
        });
        assert.equal(res.status, 400, JSON.stringify(res.data));
    }
});

test("invitation, leave and transfer paths reject a cancelled competition", async () => {
    const captain = await makeUser("Participant", "B");
    const member = await makeUser("Participant", "A");
    const invitee = await makeUser("Participant", "C");
    const competition = await makeEvent({
        format: "Competition", isCancelled: true, cancelledAt: new Date()
    });
    // Legacy/inconsistent state: draft team + pending invitation survive.
    const team = await teamEntry(competition, captain.user, [captain.user, member.user], {
        status: "Draft", rosterLocked: false, confirmedAt: null
    });
    const invitation = await TeamInvitation.create({
        event: competition._id,
        team: team._id,
        eventCode: competition.code,
        teamName: team.teamName,
        sender: captain.user._id,
        recipient: invitee.user._id,
        recipientEmail: invitee.user.email,
        sentAt: new Date("2027-01-01T09:00:00+05:00"),
        status: "Pending"
    });

    const invite = await call(`/api/participant/teams/${team._id}/invitations`, {
        method: "POST", token: captain.token,
        body: { email: (await makeUser()).user.email }
    });
    assert.equal(invite.status, 400, JSON.stringify(invite.data));
    assert.match(invite.data.message, /cancelled/i);

    const respond = await call(
        `/api/participant/invitations/${invitation._id}/respond`,
        { method: "PUT", token: invitee.token, body: { action: "Accept" } }
    );
    assert.equal(respond.status, 400);
    assert.match(respond.data.message, /cancelled/i);

    const revoke = await call(
        `/api/participant/invitations/${invitation._id}/revoke`,
        { method: "PUT", token: captain.token }
    );
    assert.equal(revoke.status, 400);
    assert.match(revoke.data.message, /cancelled/i);

    const leave = await call(`/api/participant/teams/${team._id}/leave`, {
        method: "POST", token: member.token
    });
    assert.equal(leave.status, 400);
    assert.match(leave.data.message, /cancelled/i);

    const transfer = await call(
        `/api/participant/teams/${team._id}/transfer-captain`,
        { method: "PUT", token: captain.token, body: { newCaptainId: member.user._id } }
    );
    assert.equal(transfer.status, 400);
    assert.match(transfer.data.message, /cancelled/i);

    // Nothing changed.
    const stored = await EventRegistration.findById(team._id);
    assert.equal(stored.members.length, 2);
    assert.equal(stored.captain.toString(), captain.user._id.toString());
    assert.equal((await TeamInvitation.findById(invitation._id)).status, "Pending");
});

test("duplicate active entries do not duplicate workshops and are rejected for teams", async () => {
    const me = await makeUser("Participant", "B");
    const workshop = await makeEvent();
    assert.equal((await register(workshop, me.token)).status, 201);
    // An identical registration retry replays the recorded entry instead
    // of creating a second entry or invoice.
    const again = await register(workshop, me.token);
    assert.equal(again.status, 200, JSON.stringify(again.data));
    assert.equal(again.data.idempotentReplay, true);
    assert.equal(await EventRegistration.countDocuments({
        event: workshop._id, participant: me.user._id
    }), 1);
    assert.equal(await Invoice.countDocuments({ event: workshop._id }), 1);

    const competition = await makeEvent({ format: "Competition" });
    const created = await call("/api/participant/teams", {
        method: "POST", token: me.token,
        body: { eventId: competition._id, teamName: "First Team" }
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const second = await call("/api/participant/teams", {
        method: "POST", token: me.token,
        body: { eventId: competition._id, teamName: "Second Team" }
    });
    assert.equal(second.status, 400);
    assert.match(second.data.message, /already/i);

    // Inviting someone who already belongs to an entry conflicts.
    const captain = await makeUser("Participant", "A");
    const otherComp = await makeEvent({ format: "Competition" });
    const team = await call("/api/participant/teams", {
        method: "POST", token: captain.token,
        body: { eventId: otherComp._id, teamName: "Captain Team" }
    });
    await teamEntry(otherComp, me.user, [me.user], {
        status: "Draft", rosterLocked: false, confirmedAt: null
    });
    const invite = await call(
        `/api/participant/teams/${team.data.team.teamId}/invitations`,
        { method: "POST", token: captain.token, body: { email: me.user.email } }
    );
    assert.equal(invite.status, 409, JSON.stringify(invite.data));
});

test("simultaneous registrations for the last place: one confirmed, one waiting", async () => {
    const a = await makeUser("Participant", "B");
    const b = await makeUser("Participant", "A");
    const event = await makeEvent({ capacity: 1 });

    const [ra, rb] = await Promise.all([
        register(event, a.token),
        register(event, b.token)
    ]);
    assert.deepEqual([ra.status, rb.status], [201, 201],
        JSON.stringify([ra.data, rb.data]));
    assert.deepEqual(
        [ra.data.registration.status, rb.data.registration.status].sort(),
        ["Confirmed", "Waiting"]
    );
    assert.equal(
        await EventRegistration.countDocuments({ event: event._id, status: "Confirmed" }),
        1
    );
    assert.equal(await Invoice.countDocuments({ event: event._id }), 1);
});

test("no leapfrog: a new registration settles an eligible waiting entry first", async () => {
    const waitingUser = await makeUser("Participant", "C");
    const newcomer = await makeUser("Participant", "B");
    const event = await makeEvent({ capacity: 1 });
    // Vacancy exists but an eligible entry is already queued.
    const queued = await entry(event, waitingUser.user, {
        status: "Waiting", confirmedAt: null, submissionSequence: 1
    });

    const res = await register(event, newcomer.token);
    assert.equal(res.status, 201, JSON.stringify(res.data));
    assert.equal(res.data.registration.status, "Waiting");

    assert.equal((await EventRegistration.findById(queued._id)).status, "Confirmed");
    assert.ok(await Invoice.findOne({ entry: queued._id }));
    assert.ok(await Notification.findOne({
        entry: queued._id, action: "EntryPromoted",
        recipient: waitingUser.user._id
    }));

    const mine = await myRegistrations(newcomer.token);
    const mineEntry = mine.data.schedule.waitingEntries.find(
        (r) => r.event._id === event._id.toString()
    );
    assert.equal(mineEntry.queuePosition, 1);
});

test("division order B > A > C decides promotion; skipped entries keep their place", async () => {
    const holder = await makeUser("Participant", "C");
    const event = await makeEvent({ capacity: 1 });
    const holderEntry = await entry(event, holder.user);

    const cUser = await makeUser("Participant", "C");
    const aUser = await makeUser("Participant", "A");
    const bUser = await makeUser("Participant", "B");
    // C submitted first, B last: division still wins.
    const cEntry = await entry(event, cUser.user, {
        status: "Waiting", confirmedAt: null, submissionSequence: 1,
        submittedAt: new Date("2027-01-01T08:00:00+05:00")
    });
    const aEntry = await entry(event, aUser.user, {
        status: "Waiting", confirmedAt: null, submissionSequence: 2,
        submittedAt: new Date("2027-01-01T08:30:00+05:00")
    });
    const bEntry = await entry(event, bUser.user, {
        status: "Waiting", confirmedAt: null, submissionSequence: 3,
        submittedAt: new Date("2027-01-01T09:00:00+05:00")
    });

    const withdrawn = await call(
        `/api/participant/registrations/${holderEntry._id}/withdraw`,
        { method: "PUT", token: holder.token }
    );
    assert.equal(withdrawn.status, 200, JSON.stringify(withdrawn.data));

    assert.equal((await EventRegistration.findById(bEntry._id)).status, "Confirmed");
    assert.equal((await EventRegistration.findById(aEntry._id)).status, "Waiting");
    assert.equal((await EventRegistration.findById(cEntry._id)).status, "Waiting");
    assert.ok(await Invoice.findOne({ entry: bEntry._id }));

    const aSchedule = await myRegistrations(aUser.token);
    assert.equal(aSchedule.data.schedule.waitingEntries[0].queuePosition, 1);
    const cSchedule = await myRegistrations(cUser.token);
    assert.equal(cSchedule.data.schedule.waitingEntries[0].queuePosition, 2);
});

test("cross-event settlement: latest closing first, code breaks ties, allowance is sequential", async () => {
    // P has one allowance slot left and is queued in two vacant events.
    const p = await makeUser("Participant", "B");
    await giveConfirmed(p.user, 4);
    const early = await makeEvent({
        code: "XEARLY",
        capacity: 1,
        closingTime: new Date("2027-01-04T18:00:00+05:00")
    });
    const late = await makeEvent({
        code: "XLATE",
        capacity: 1,
        closingTime: new Date("2027-01-06T18:00:00+05:00")
    });
    const earlyEntry = await entry(early, p.user, {
        status: "Waiting", confirmedAt: null, submissionSequence: 1
    });
    const lateEntry = await entry(late, p.user, {
        status: "Waiting", confirmedAt: null, submissionSequence: 1
    });

    // Any registration triggers a global settlement.
    const trigger = await makeUser("Participant", "A");
    assert.equal((await register(await makeEvent(), trigger.token)).status, 201);

    // Latest closing wins the single remaining allowance slot.
    assert.equal((await EventRegistration.findById(lateEntry._id)).status, "Confirmed");
    assert.equal((await EventRegistration.findById(earlyEntry._id)).status, "Waiting");

    // Same closing time: the smaller event code settles first.
    const q = await makeUser("Participant", "B");
    await giveConfirmed(q.user, 4);
    const closing = new Date("2027-01-06T12:00:00+05:00");
    const tieB = await makeEvent({ code: "XTIEB", capacity: 1, closingTime: closing });
    const tieA = await makeEvent({ code: "XTIEA", capacity: 1, closingTime: closing });
    const tieBEntry = await entry(tieB, q.user, {
        status: "Waiting", confirmedAt: null, submissionSequence: 1
    });
    const tieAEntry = await entry(tieA, q.user, {
        status: "Waiting", confirmedAt: null, submissionSequence: 1
    });

    const trigger2 = await makeUser("Participant", "A");
    assert.equal((await register(await makeEvent(), trigger2.token)).status, 201);

    assert.equal((await EventRegistration.findById(tieAEntry._id)).status, "Confirmed");
    assert.equal((await EventRegistration.findById(tieBEntry._id)).status, "Waiting");
});

test("a conflict-blocked waiting entry is skipped, retained, then promoted when eligible", async () => {
    const holder = await makeUser("Participant", "C");
    const blocked = await makeUser("Participant", "B");
    const eligible = await makeUser("Participant", "A");

    const target = await scheduled(
        await makeEvent({ capacity: 1 }), 1, "09:00", "10:00"
    );
    const holderEntry = await entry(target, holder.user);

    const blocker = await scheduled(await makeEvent(), 1, "09:30", "10:30");
    const blockerEntry = await entry(blocker, blocked.user);

    const blockedEntry = await entry(target, blocked.user, {
        status: "Waiting", confirmedAt: null, submissionSequence: 1,
        submittedAt: new Date("2027-01-01T08:00:00+05:00")
    });
    const eligibleEntry = await entry(target, eligible.user, {
        status: "Waiting", confirmedAt: null, submissionSequence: 2,
        submittedAt: new Date("2027-01-01T08:30:00+05:00")
    });

    // Holder withdraws: B-division entry is first but clash-blocked,
    // so it is skipped (and retained) and the A entry is promoted.
    let res = await call(
        `/api/participant/registrations/${holderEntry._id}/withdraw`,
        { method: "PUT", token: holder.token }
    );
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal((await EventRegistration.findById(blockedEntry._id)).status, "Waiting");
    assert.equal((await EventRegistration.findById(eligibleEntry._id)).status, "Confirmed");

    // Blocked user drops the clashing session, then the promoted
    // user withdraws: the retained entry now takes the place.
    res = await call(
        `/api/participant/registrations/${blockerEntry._id}/withdraw`,
        { method: "PUT", token: blocked.token }
    );
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal((await EventRegistration.findById(blockedEntry._id)).status, "Waiting");

    res = await call(
        `/api/participant/registrations/${eligibleEntry._id}/withdraw`,
        { method: "PUT", token: eligible.token }
    );
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal((await EventRegistration.findById(blockedEntry._id)).status, "Confirmed");
    assert.ok(await Invoice.findOne({ entry: blockedEntry._id }));
    assert.ok(await Notification.findOne({
        entry: blockedEntry._id, action: "EntryPromoted",
        recipient: blocked.user._id
    }));
});

test("captain transfer and direct team confirmation notify every member", async () => {
    const captain = await makeUser("Participant", "B");
    const member = await makeUser("Participant", "A");
    const competition = await makeEvent({ format: "Competition", capacity: 2 });
    const teamId = await draftTeam(competition, captain, member);

    const transferred = await call(
        `/api/participant/teams/${teamId}/transfer-captain`,
        { method: "PUT", token: captain.token, body: { newCaptainId: member.user._id } }
    );
    assert.equal(transferred.status, 200, JSON.stringify(transferred.data));
    assert.equal(
        await Notification.countDocuments({ entry: teamId, action: "CaptainTransferred" }),
        2
    );

    const submitted = await submitTeam(teamId, member.token);
    assert.equal(submitted.status, 200, JSON.stringify(submitted.data));
    assert.equal(submitted.data.entry.status, "Confirmed");
    assert.ok(await Invoice.findOne({ entry: teamId }));
    assert.equal(
        await Notification.countDocuments({ entry: teamId, action: "EntryConfirmed" }),
        2
    );
});
