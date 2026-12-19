import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";

process.env.JWT_SECRET = "section10-test-secret";

const { createApp } = await import("../server.js");
const { default: Festival } = await import("../models/Festival.js");
const { default: User } = await import("../models/User.js");
const { default: Event } = await import("../models/Event.js");
const { default: Venue } = await import("../models/Venue.js");
const { default: EventRegistration } =
    await import("../models/EventRegistration.js");
const { default: Invoice } = await import("../models/Invoice.js");
const { default: Attendance } = await import("../models/Attendance.js");
const { default: Evaluation } = await import("../models/Evaluation.js");
const { default: CompetitionResult } =
    await import("../models/CompetitionResult.js");
const { default: Appeal } = await import("../models/Appeal.js");
const { default: Notification } = await import("../models/Notification.js");
const { default: AuditLog } = await import("../models/AuditLog.js");

let replSet, server, base, admin, organizer, venue;
let counter = 0;

const OPENING = new Date("2027-01-01T09:00:00+05:00");
const CLOSING = new Date("2027-01-05T09:00:00+05:00");
const CLOCK = new Date("2027-01-10T12:00:00+05:00");
const DAY_MS = 24 * 60 * 60 * 1000;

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
        name: `Section10 User ${counter}`,
        email: `section10-${counter}@test.local`,
        password: "password123",
        role,
        ...(role === "Participant"
            ? { university: "U", division: "B" }
            : {})
    });
    return { user, token: tokenFor(user) };
};

const makeJudges = async () => [
    await makeUser("Judge"),
    await makeUser("Judge"),
    await makeUser("Judge")
];

const makeMembers = async (count = 4) => {
    const members = [];
    for (let index = 0; index < count; index += 1) {
        members.push(await makeUser());
    }
    return members;
};

const setClock = (date) =>
    Festival.updateOne(
        { _id: "UNIVERSITY_TECH_FESTIVAL" },
        { $set: { festivalClock: date } }
    );

const makeCompetition = async (judges) => {
    counter += 1;
    return Event.create({
        code: `S10E${String(counter).padStart(3, "0")}`,
        title: `Section10 Competition ${counter}`,
        description: "Test competition",
        format: "Competition",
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
        assignedJudges: judges.map((judge) => judge.user._id)
    });
};

const makeTeam = async (event, members, teamName, submissionSequence) => {
    const captain = members[0];
    const entry = await EventRegistration.create({
        event: event._id,
        entryType: "Team",
        teamName,
        originalTeamName: teamName,
        participant: captain.user._id,
        captain: captain.user._id,
        originalCaptain: captain.user._id,
        members: members.map((member) => ({
            participant: member.user._id,
            division: "B"
        })),
        originalMembers: members.map((member) => ({
            participant: member.user._id,
            division: "B"
        })),
        rosterLocked: true,
        submissionDivision: "B",
        submissionSequence,
        submittedAt: new Date(
            OPENING.getTime() + submissionSequence * 60_000
        ),
        confirmedAt: new Date("2027-01-02T09:00:00+05:00"),
        status: "Confirmed"
    });
    const invoice = await Invoice.create({
        entry: entry._id,
        event: event._id,
        eventCode: event.code,
        eventTitle: event.title,
        entryType: "Team",
        teamName,
        participants: members.map((member) => member.user._id),
        paymentAuthorizedUser: captain.user._id,
        originalFee: 1000,
        discountPercentage: 0,
        discountAmount: 0,
        amountDue: 1000,
        amountPaid: 1000,
        balanceDue: 0,
        status: "Paid",
        confirmedAt: entry.confirmedAt,
        issuedAt: entry.confirmedAt
    });
    return { entry, invoice, members, teamName };
};

// Builds a competition with finalized attendance and submitted
// evaluations, ready to publish. Specs: { name, scoreSets, excluded }.
const buildCompetition = async (specs) => {
    const judges = await makeJudges();
    const event = await makeCompetition(judges);
    const teams = [];
    for (const [index, spec] of specs.entries()) {
        const members = await makeMembers();
        const team = await makeTeam(event, members, spec.name, index + 1);
        teams.push({ ...team, spec });
    }

    await Attendance.create({
        event: event._id,
        eventCode: event.code,
        eventTitle: event.title,
        eventFormat: event.format,
        openedBy: organizer.user._id,
        openedAt: CLOCK,
        scheduleSnapshot: {
            festivalDay: event.festivalDay,
            venue: venue._id,
            venueCode: venue.code,
            venueName: venue.name,
            sessionStart: event.sessionStart,
            sessionEnd: event.sessionEnd,
            scheduleVersion: event.scheduleVersion,
            assignedJudges: event.assignedJudges
        },
        entries: teams.map((team) => {
            const present = team.spec.excluded
                ? team.members.slice(1)
                : team.members.slice(0, 3);
            const captainPresent = present.includes(team.members[0]);
            const eligible = captainPresent && present.length >= 3;
            return {
                registration: team.entry._id,
                invoice: team.invoice._id,
                entryType: "Team",
                teamName: team.teamName,
                originalCaptain: team.members[0].user._id,
                submittedRosterSize: team.members.length,
                members: team.members.map((member) => ({
                    participant: member.user._id,
                    name: member.user.name,
                    email: member.user.email,
                    status: present.includes(member) ? "Present" : "Absent"
                })),
                eligibilityStatus: eligible ? "Eligible" : "Excluded",
                exclusionReason: eligible
                    ? null
                    : "The original captain was absent.",
                presentCount: present.length,
                requiredPresentCount: 3,
                captainPresent
            };
        }),
        isFinalized: true,
        finalizedBy: organizer.user._id,
        finalizedAt: CLOCK
    });

    for (const team of teams) {
        if (team.spec.excluded) continue;
        for (const [index, judge] of judges.entries()) {
            const scores = team.spec.scoreSets[index] || team.spec.scoreSets[0];
            await Evaluation.create({
                event: event._id,
                registration: team.entry._id,
                judge: judge.user._id,
                submittedScores: scores,
                submittedAt: CLOCK,
                submissionHistory: [
                    {
                        scores,
                        submittedBy: judge.user._id,
                        submittedAt: CLOCK,
                        version: 1
                    }
                ],
                evaluationVersion: 1
            });
        }
    }
    return { judges, event, teams };
};

const publish = async (event) => {
    const result = await call(
        `/api/organizer/events/${event._id}/results/publish`,
        { method: "POST", token: organizer.token }
    );
    assert.equal(result.status, 201, JSON.stringify(result.data));
    return result;
};

const submitAppeal = (team, token, body) =>
    call(`/api/participant/registrations/${team.entry._id}/appeal`, {
        method: "POST",
        token,
        body
    });

const getAppealView = (team, token) =>
    call(`/api/participant/registrations/${team.entry._id}/appeal`, {
        token
    });

const rule = (appealId, body, token = admin.token) =>
    call(`/api/admin/appeals/${appealId}/rule`, {
        method: "PUT",
        token,
        body
    });

const captain = (team) => team.members[0];

before(async () => {
    replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: "wiredTiger" }
    });
    await mongoose.connect(replSet.getUri("techfest-test10"));

    admin = await makeUser("Admin");
    organizer = await makeUser("Organizer");
    venue = await Venue.create({
        code: "HALL10",
        name: "Main Hall",
        capacity: 200
    });
    await Festival.create({
        name: "University Technology Festival",
        startDate: new Date("2027-01-10T00:00:00+05:00"),
        endDate: new Date("2027-01-12T23:59:59+05:00"),
        festivalClock: CLOCK,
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

test("submission guards, privacy, idempotent retry and admin/participant views", async () => {
    await setClock(CLOCK);
    const { event, teams } = await buildCompetition([
        {
            name: "Alpha",
            scoreSets: [{ design: 80, execution: 90, impact: 70 }]
        },
        {
            name: "Bravo",
            scoreSets: [{ design: 90, execution: 80, impact: 80 }]
        },
        {
            name: "Charlie Excluded",
            scoreSets: [{ design: 70, execution: 70, impact: 70 }],
            excluded: true
        }
    ]);
    const [alpha, bravo, charlie] = teams;
    const grounds =
        "The execution score does not match the demonstration we gave.";

    // Before publication the appeal view is useful and submission is
    // refused because the window has not opened.
    const beforeView = await getAppealView(alpha, captain(alpha).token);
    assert.equal(beforeView.status, 200);
    assert.equal(beforeView.data.appeal, null);
    assert.equal(beforeView.data.canAppeal, false);
    assert.equal(beforeView.data.appealWindow.isOpen, false);
    assert.equal(beforeView.data.appealWindow.opensAt, null);
    assert.equal(beforeView.data.isRecordedCaptain, true);
    assert.equal(beforeView.data.result, null);

    const tooEarly = await submitAppeal(alpha, captain(alpha).token, {
        criterion: "execution",
        grounds
    });
    assert.equal(tooEarly.status, 409);
    assert.equal(tooEarly.data.code, "APPEAL_WINDOW_NOT_OPEN");

    await publish(event);

    const captainView = await getAppealView(alpha, captain(alpha).token);
    assert.equal(captainView.data.canAppeal, true);
    assert.equal(captainView.data.canAppealReason, null);
    assert.equal(captainView.data.appealWindow.isOpen, true);
    assert.equal(
        new Date(captainView.data.appealWindow.opensAt).getTime(),
        CLOCK.getTime()
    );
    assert.equal(
        new Date(captainView.data.appealWindow.closesAt).getTime(),
        CLOCK.getTime() + DAY_MS
    );
    assert.deepEqual(
        [
            captainView.data.result.status,
            captainView.data.result.rank,
            captainView.data.result.version,
            captainView.data.result.currentVersion
        ],
        ["Ranked", 2, 1, 1]
    );
    assert.equal(
        new Date(captainView.data.result.firstPublishedAt).getTime(),
        CLOCK.getTime()
    );

    const memberView = await getAppealView(alpha, alpha.members[1].token);
    assert.equal(memberView.data.canAppeal, false);
    assert.equal(memberView.data.isRecordedCaptain, false);
    assert.match(memberView.data.canAppealReason, /recorded captain/);

    const excludedView = await getAppealView(
        charlie,
        captain(charlie).token
    );
    assert.equal(excludedView.data.result.status, "Excluded");
    assert.equal(excludedView.data.result.rank, null);
    assert.equal(excludedView.data.canAppeal, false);

    // Only the recorded captain of a ranked team may appeal; a
    // non-member learns nothing.
    const nonCaptain = await submitAppeal(alpha, alpha.members[1].token, {
        criterion: "execution",
        grounds
    });
    assert.equal(nonCaptain.status, 403);
    assert.equal(nonCaptain.data.code, "NOT_RECORDED_CAPTAIN");

    const excluded = await submitAppeal(charlie, captain(charlie).token, {
        criterion: "design",
        grounds
    });
    assert.equal(excluded.status, 409);
    assert.equal(excluded.data.code, "NOT_RANKED");

    const outsider = await makeUser();
    const outsiderSubmit = await submitAppeal(alpha, outsider.token, {
        criterion: "execution",
        grounds
    });
    assert.equal(outsiderSubmit.status, 404);
    const outsiderView = await getAppealView(alpha, outsider.token);
    assert.equal(outsiderView.status, 404);
    assert.ok(!JSON.stringify(outsiderView.data).includes(grounds));

    // Criterion and grounds validation.
    for (const [body, code] of [
        [{ criterion: "speed", grounds }, "INVALID_CRITERION"],
        [{ criterion: "execution", grounds: "too short" }, "INVALID_GROUNDS"],
        [
            { criterion: "execution", grounds: "x".repeat(1001) },
            "INVALID_GROUNDS"
        ],
        [{ criterion: "execution" }, "INVALID_GROUNDS"]
    ]) {
        const invalid = await submitAppeal(
            alpha,
            captain(alpha).token,
            body
        );
        assert.equal(invalid.status, 400, JSON.stringify(invalid.data));
        assert.equal(invalid.data.code, code);
    }
    assert.equal(await Appeal.countDocuments({ event: event._id }), 0);

    // Case-insensitive criterion, trimmed grounds, stored lowercase.
    const submitted = await submitAppeal(alpha, captain(alpha).token, {
        criterion: "EXECUTION",
        grounds: `  ${grounds}  `
    });
    assert.equal(submitted.status, 201, JSON.stringify(submitted.data));
    assert.equal(submitted.data.idempotentReplay, false);
    const appeal = submitted.data.appeal;
    assert.equal(appeal.criterion, "execution");
    assert.equal(appeal.grounds, grounds);
    assert.equal(appeal.status, "Pending");
    assert.equal(appeal.challengedResultVersion, 1);
    assert.equal(appeal.currentResultVersion, 1);
    assert.equal(appeal.disputedAverage, "90.00");
    assert.equal(appeal.currentRank, 2);
    assert.equal(appeal.members.length, 4);
    assert.equal(
        new Date(appeal.submittedAt).getTime(),
        CLOCK.getTime()
    );
    assert.equal(
        new Date(appeal.appealWindowEndsAt).getTime(),
        CLOCK.getTime() + DAY_MS
    );
    assert.equal(appeal.ruling, null);

    const audits = await AuditLog.find({
        event: event._id,
        action: "AppealSubmitted"
    });
    assert.equal(audits.length, 1);
    assert.equal(audits[0].entityType, "Appeal");
    assert.equal(audits[0].entity.toString(), appeal.id);
    assert.ok(audits[0].actor.equals(captain(alpha).user._id));
    assert.equal(audits[0].occurredAt.getTime(), CLOCK.getTime());
    assert.ok(!JSON.stringify(audits).includes(grounds));

    // Identical retry replays; any different second appeal is refused.
    const retry = await submitAppeal(alpha, captain(alpha).token, {
        criterion: "Execution",
        grounds
    });
    assert.equal(retry.status, 200);
    assert.equal(retry.data.idempotentReplay, true);
    assert.equal(retry.data.appeal.id, appeal.id);

    for (const body of [
        { criterion: "design", grounds },
        { criterion: "execution", grounds: `${grounds} Please recheck.` }
    ]) {
        const second = await submitAppeal(alpha, captain(alpha).token, body);
        assert.equal(second.status, 409);
        assert.equal(second.data.code, "APPEAL_ALREADY_SUBMITTED");
    }
    const memberRetry = await submitAppeal(alpha, alpha.members[1].token, {
        criterion: "execution",
        grounds
    });
    assert.equal(memberRetry.status, 403);
    assert.equal(memberRetry.data.code, "NOT_RECORDED_CAPTAIN");
    assert.equal(await Appeal.countDocuments({ event: event._id }), 1);
    assert.equal(
        await AuditLog.countDocuments({
            event: event._id,
            action: "AppealSubmitted"
        }),
        1
    );

    // Participant lists: appellant and roster members only.
    for (const member of [captain(alpha), alpha.members[2]]) {
        const list = await call("/api/participant/appeals", {
            token: member.token
        });
        assert.equal(list.data.count, 1);
        assert.equal(list.data.appeals[0].id, appeal.id);
        assert.equal(list.data.appeals[0].grounds, grounds);
    }
    for (const other of [captain(bravo), outsider]) {
        const list = await call("/api/participant/appeals", {
            token: other.token
        });
        assert.ok(
            !list.data.appeals.some((candidate) => candidate.id === appeal.id)
        );
        assert.ok(!JSON.stringify(list.data).includes(grounds));
    }

    const memberAfter = await getAppealView(alpha, alpha.members[1].token);
    assert.equal(memberAfter.data.appeal.id, appeal.id);
    assert.equal(memberAfter.data.canAppeal, false);

    // Grounds are never public.
    const publicResults = await call(`/api/events/${event._id}/results`);
    assert.equal(publicResults.status, 200);
    assert.ok(!JSON.stringify(publicResults.data).includes(grounds));
    assert.ok(!JSON.stringify(publicResults.data).includes("appeal"));

    // Admin list filters and DTO; admin detail with current result.
    const adminList = await call(
        `/api/admin/appeals?event=${event._id}&status=pending&q=alpha`,
        { token: admin.token }
    );
    assert.equal(adminList.status, 200);
    assert.equal(adminList.data.count, 1);
    const listed = adminList.data.appeals[0];
    assert.equal(listed.appellant.id, captain(alpha).user._id.toString());
    assert.equal(listed.appellant.name, captain(alpha).user.name);
    assert.equal(listed.appellant.email, captain(alpha).user.email);
    assert.equal(listed.event.code, event.code);
    assert.equal(listed.team.teamName, "Alpha");
    assert.equal(listed.teamName, "Alpha");
    assert.equal(listed.disputedAverage, "90.00");
    assert.equal(listed.currentRank, 2);
    assert.equal(listed.currentResultVersion, 1);
    assert.equal(listed.challengedResultVersion, 1);

    const byCode = await call(
        `/api/admin/appeals?event=${event.code}&q=${encodeURIComponent(
            captain(alpha).user.email
        )}`,
        { token: admin.token }
    );
    assert.equal(byCode.data.count, 1);
    const acceptedOnly = await call(
        `/api/admin/appeals?event=${event._id}&status=Accepted`,
        { token: admin.token }
    );
    assert.equal(acceptedOnly.data.count, 0);

    const detail = await call(`/api/admin/appeals/${appeal.id}`, {
        token: admin.token
    });
    assert.equal(detail.status, 200);
    assert.equal(detail.data.appeal.grounds, grounds);
    assert.equal(detail.data.currentResult.version, 1);
    assert.equal(detail.data.currentResult.rankings.length, 2);
    assert.equal(detail.data.appealWindow.isOpen, true);

    const missing = await call(
        `/api/admin/appeals/${new mongoose.Types.ObjectId()}`,
        { token: admin.token }
    );
    assert.equal(missing.status, 404);

    // Role boundaries.
    const participantAdmin = await call("/api/admin/appeals", {
        token: captain(alpha).token
    });
    assert.equal(participantAdmin.status, 403);
    const adminParticipant = await call("/api/participant/appeals", {
        token: admin.token
    });
    assert.equal(adminParticipant.status, 403);
});

test("window boundaries are exclusive at the end, republication never restarts, timely appeals stay actionable", async () => {
    await setClock(CLOCK);
    const { event, teams } = await buildCompetition([
        {
            name: "Alpha",
            scoreSets: [{ design: 80, execution: 90, impact: 70 }]
        },
        {
            name: "Bravo",
            scoreSets: [{ design: 90, execution: 80, impact: 80 }]
        },
        {
            name: "Charlie",
            scoreSets: [{ design: 70, execution: 70, impact: 70 }]
        }
    ]);
    const [alpha, bravo, charlie] = teams;
    await publish(event);
    const alphaGrounds = "Our design average was recorded too low.";
    const bravoGrounds = "Our impact average was recorded too low.";

    // Before the window opens (festival clock before first publication).
    await setClock(new Date(CLOCK.getTime() - 1));
    const notOpen = await submitAppeal(alpha, captain(alpha).token, {
        criterion: "design",
        grounds: alphaGrounds
    });
    assert.equal(notOpen.status, 409);
    assert.equal(notOpen.data.code, "APPEAL_WINDOW_NOT_OPEN");

    // Exactly at first publication the window is open.
    await setClock(CLOCK);
    const alphaAppeal = await submitAppeal(alpha, captain(alpha).token, {
        criterion: "design",
        grounds: alphaGrounds
    });
    assert.equal(alphaAppeal.status, 201, JSON.stringify(alphaAppeal.data));

    // One millisecond before the end is still inside the window.
    await setClock(new Date(CLOCK.getTime() + DAY_MS - 1));
    const bravoAppeal = await submitAppeal(bravo, captain(bravo).token, {
        criterion: "impact",
        grounds: bravoGrounds
    });
    assert.equal(bravoAppeal.status, 201, JSON.stringify(bravoAppeal.data));

    // Exactly at firstPublishedAt + 24h the window is closed.
    await setClock(new Date(CLOCK.getTime() + DAY_MS));
    const late = await submitAppeal(charlie, captain(charlie).token, {
        criterion: "design",
        grounds: "Our design average was recorded too low."
    });
    assert.equal(late.status, 409);
    assert.equal(late.data.code, "APPEAL_WINDOW_CLOSED");

    const closedView = await getAppealView(charlie, captain(charlie).token);
    assert.equal(closedView.data.canAppeal, false);
    assert.equal(closedView.data.appealWindow.isOpen, false);
    assert.equal(closedView.data.appealWindow.status, "Closed");

    // Identical retry still replays after the window closes.
    const retryAfterClose = await submitAppeal(
        alpha,
        captain(alpha).token,
        { criterion: "design", grounds: alphaGrounds }
    );
    assert.equal(retryAfterClose.status, 200);
    assert.equal(retryAfterClose.data.idempotentReplay, true);

    // A timely pending appeal is ruled after the window closes; the
    // new version carries the original firstPublishedAt.
    await setClock(new Date(CLOCK.getTime() + DAY_MS + 3_600_000));
    const ruled = await rule(alphaAppeal.data.appeal.id, {
        decision: "Accepted",
        reasons: "The design scorecard was transcribed incorrectly.",
        certifiedScore: 100,
        expectedResultVersion: 1
    });
    assert.equal(ruled.status, 200, JSON.stringify(ruled.data));
    assert.equal(ruled.data.result.version, 2);
    assert.equal(
        new Date(ruled.data.result.firstPublishedAt).getTime(),
        CLOCK.getTime()
    );
    assert.equal(ruled.data.result.rankings[0].teamName, "Alpha");
    assert.equal(ruled.data.result.rankings[0].totalScore, "85.00");

    // Republication does not restart the window for other teams.
    const lateAfterRepublish = await submitAppeal(
        charlie,
        captain(charlie).token,
        {
            criterion: "design",
            grounds: "Our design average was recorded too low."
        }
    );
    assert.equal(lateAfterRepublish.status, 409);
    assert.equal(lateAfterRepublish.data.code, "APPEAL_WINDOW_CLOSED");

    // Identical retry replays even after the ruling.
    const retryAfterRuling = await submitAppeal(
        alpha,
        captain(alpha).token,
        { criterion: "design", grounds: alphaGrounds }
    );
    assert.equal(retryAfterRuling.status, 200);
    assert.equal(retryAfterRuling.data.appeal.status, "Accepted");

    // The other timely appeal is still actionable against version 2.
    const bravoRuled = await rule(bravoAppeal.data.appeal.id, {
        decision: "Rejected",
        reasons: "The impact scores match the submitted scorecards.",
        expectedResultVersion: 2
    });
    assert.equal(bravoRuled.status, 200, JSON.stringify(bravoRuled.data));
    assert.equal(bravoRuled.data.appeal.status, "Rejected");
    assert.equal(bravoRuled.data.result.version, 2);

    const bravoRetry = await submitAppeal(bravo, captain(bravo).token, {
        criterion: "impact",
        grounds: bravoGrounds
    });
    assert.equal(bravoRetry.status, 200);
    assert.equal(bravoRetry.data.appeal.status, "Rejected");

    await setClock(CLOCK);
});

test("acceptance reranks exactly, preserves judge records and history, notifies changed teams once", async () => {
    await setClock(CLOCK);
    const { event, teams } = await buildCompetition([
        {
            name: "Alpha",
            scoreSets: [
                { design: 80, execution: 90, impact: 70 },
                { design: 81, execution: 90, impact: 70 },
                { design: 82, execution: 91, impact: 70 }
            ]
        },
        {
            name: "Bravo",
            scoreSets: [{ design: 90, execution: 80, impact: 80 }]
        },
        {
            name: "Charlie",
            scoreSets: [{ design: 70, execution: 70, impact: 70 }]
        },
        {
            name: "Delta",
            scoreSets: [{ design: 60, execution: 60, impact: 60 }]
        },
        {
            name: "Echo Excluded",
            scoreSets: [{ design: 50, execution: 50, impact: 50 }],
            excluded: true
        }
    ]);
    const [alpha, bravo, charlie, delta, echo] = teams;
    await publish(event);

    const submitted = await submitAppeal(alpha, captain(alpha).token, {
        criterion: "execution",
        grounds: "The execution average ignores our working prototype."
    });
    assert.equal(submitted.status, 201);
    const appealId = submitted.data.appeal.id;
    assert.equal(submitted.data.appeal.disputedAverage, "90.33");
    assert.equal(submitted.data.appeal.currentRank, 2);

    // Ruling validation and superseded expectation while pending.
    for (const [body, status, code] of [
        [
            { decision: "Maybe", reasons: "Valid reasons here.", expectedResultVersion: 1 },
            400,
            "INVALID_DECISION"
        ],
        [
            { decision: "Accepted", reasons: "no", certifiedScore: 100, expectedResultVersion: 1 },
            400,
            "INVALID_RULING_REASONS"
        ],
        [
            { decision: "Accepted", reasons: "Valid reasons here.", certifiedScore: 100 },
            400,
            "INVALID_EXPECTED_RESULT_VERSION"
        ],
        [
            { decision: "Accepted", reasons: "Valid reasons here.", certifiedScore: 100, expectedResultVersion: 1.5 },
            400,
            "INVALID_EXPECTED_RESULT_VERSION"
        ],
        [
            { decision: "Accepted", reasons: "Valid reasons here.", certifiedScore: 90.5, expectedResultVersion: 1 },
            400,
            "INVALID_CERTIFIED_SCORE"
        ],
        [
            { decision: "Accepted", reasons: "Valid reasons here.", certifiedScore: 101, expectedResultVersion: 1 },
            400,
            "INVALID_CERTIFIED_SCORE"
        ],
        [
            { decision: "Accepted", reasons: "Valid reasons here.", certifiedScore: -1, expectedResultVersion: 1 },
            400,
            "INVALID_CERTIFIED_SCORE"
        ]
    ]) {
        const invalid = await rule(appealId, body);
        assert.equal(invalid.status, status, JSON.stringify(invalid.data));
        assert.equal(invalid.data.code, code);
    }
    const superseded = await rule(appealId, {
        decision: "Accepted",
        reasons: "The execution scorecard was transcribed incorrectly.",
        certifiedScore: 100,
        expectedResultVersion: 99
    });
    assert.equal(superseded.status, 409);
    assert.equal(superseded.data.code, "SUPERSEDED_RANKING");
    assert.equal(superseded.data.currentResultVersion, 1);
    assert.equal(
        (await Appeal.findById(appealId)).status,
        "Pending"
    );

    const evaluationsBefore = await Evaluation.find({ event: event._id })
        .sort({ registration: 1, judge: 1 })
        .lean();
    const version1Before = await CompetitionResult.findOne({
        event: event._id,
        version: 1
    }).lean();

    const rulingBody = {
        decision: "accepted",
        reasons: "The execution scorecard was transcribed incorrectly.",
        certifiedScore: 100,
        expectedResultVersion: 1
    };
    const ruled = await rule(appealId, rulingBody);
    assert.equal(ruled.status, 200, JSON.stringify(ruled.data));
    assert.equal(ruled.data.idempotentReplay, false);
    assert.equal(ruled.data.appeal.status, "Accepted");
    assert.equal(ruled.data.appeal.ruling.decision, "Accepted");
    assert.equal(ruled.data.appeal.ruling.certifiedScore, 100);
    assert.equal(ruled.data.appeal.ruling.reviewedResultVersion, 1);
    assert.equal(ruled.data.appeal.ruling.publishedResultVersion, 2);
    assert.equal(ruled.data.appeal.rulingHistory.length, 1);
    assert.equal(ruled.data.appeal.disputedAverage, "100.00");
    assert.equal(ruled.data.appeal.currentRank, 1);
    assert.equal(ruled.data.result.version, 2);
    assert.equal(ruled.data.result.source, "Appeal");
    assert.deepEqual(
        ruled.data.result.rankings.map((row) => [
            row.rank,
            row.teamName,
            row.totalScore
        ]),
        [
            [1, "Alpha", "85.70"],
            [2, "Bravo", "82.00"],
            [3, "Charlie", "70.00"],
            [4, "Delta", "60.00"]
        ]
    );
    assert.deepEqual(ruled.data.result.rankings[0].criterionAverages, {
        design: "81.00",
        execution: "100.00",
        impact: "70.00"
    });
    assert.equal(ruled.data.result.excludedTeams.length, 1);
    assert.equal(ruled.data.result.excludedTeams[0].teamName, "Echo Excluded");

    // Stored version 2: override on the appellant row only, frozen
    // evaluation snapshots and excluded teams carried over exactly.
    const version2 = await CompetitionResult.findOne({
        event: event._id,
        version: 2
    }).lean();
    assert.equal(version2.source, "Appeal");
    assert.equal(version2.appeal.toString(), appealId);
    assert.ok(version2.publishedBy.equals(admin.user._id));
    assert.equal(
        new Date(version2.firstPublishedAt).getTime(),
        CLOCK.getTime()
    );
    const alphaRow = version2.rankings.find(
        (row) => row.teamName === "Alpha"
    );
    assert.equal(alphaRow.certifiedOverrides.length, 1);
    assert.equal(alphaRow.certifiedOverrides[0].criterion, "execution");
    assert.equal(alphaRow.certifiedOverrides[0].certifiedScore, 100);
    assert.equal(
        alphaRow.certifiedOverrides[0].appeal.toString(),
        appealId
    );
    assert.equal(
        alphaRow.certifiedOverrides[0].rulingReason,
        rulingBody.reasons
    );
    assert.ok(
        alphaRow.certifiedOverrides[0].ruledBy.equals(admin.user._id)
    );
    const alphaRowBefore = version1Before.rankings.find(
        (row) => row.teamName === "Alpha"
    );
    assert.deepEqual(alphaRow.evaluations, alphaRowBefore.evaluations);
    for (const row of version2.rankings) {
        if (row.teamName !== "Alpha") {
            assert.deepEqual(row.certifiedOverrides, []);
        }
    }
    assert.deepEqual(version2.excludedTeams, version1Before.excludedTeams);

    // Judge records are byte-for-byte the records publication locked.
    const evaluationsAfter = await Evaluation.find({ event: event._id })
        .sort({ registration: 1, judge: 1 })
        .lean();
    assert.deepEqual(evaluationsAfter, evaluationsBefore);
    assert.ok(evaluationsAfter.every((evaluation) => evaluation.isLocked));

    // Version 1 remains retrievable exactly as first published.
    const original = await call(`/api/events/${event._id}/results?version=1`);
    assert.equal(original.data.result.version, 1);
    assert.equal(original.data.result.rankings[0].teamName, "Bravo");
    assert.equal(original.data.result.rankings[1].totalScore, "81.35");
    const current = await call(`/api/events/${event._id}/results`);
    assert.deepEqual(current.data.result.availableVersions, [1, 2]);
    assert.equal(current.data.result.rankings[0].teamName, "Alpha");

    // Notifications: appellant ruled once; every other member of a
    // changed team (Alpha display + rank, Bravo rank) revised once;
    // unchanged and excluded teams hear nothing.
    const ruledNotifications = await Notification.find({
        event: event._id,
        action: "AppealRuled"
    });
    assert.equal(ruledNotifications.length, 1);
    assert.ok(
        ruledNotifications[0].recipient.equals(captain(alpha).user._id)
    );
    assert.equal(ruledNotifications[0].details.appealId, appealId);
    assert.equal(ruledNotifications[0].details.version, 2);
    assert.equal(ruledNotifications[0].details.oldRank, 2);
    assert.equal(ruledNotifications[0].details.newRank, 1);
    assert.equal(ruledNotifications[0].details.oldTotal, "81.35");
    assert.equal(ruledNotifications[0].details.newTotal, "85.70");

    const revised = await Notification.find({
        event: event._id,
        action: "ResultsRevised"
    });
    const revisedRecipients = new Set(
        revised.map((notification) => notification.recipient.toString())
    );
    const expectedRevised = [
        ...alpha.members.slice(1),
        ...bravo.members
    ].map((member) => member.user._id.toString());
    assert.deepEqual(revisedRecipients, new Set(expectedRevised));
    assert.equal(revised.length, expectedRevised.length);
    for (const team of [charlie, delta, echo]) {
        assert.ok(
            team.members.every(
                (member) =>
                    !revisedRecipients.has(member.user._id.toString())
            )
        );
    }
    const bravoRevised = revised.find((notification) =>
        notification.recipient.equals(captain(bravo).user._id)
    );
    assert.equal(bravoRevised.details.oldRank, 1);
    assert.equal(bravoRevised.details.newRank, 2);
    assert.equal(bravoRevised.details.oldTotal, "82.00");
    assert.equal(bravoRevised.details.newTotal, "82.00");

    // Audit: submission, acceptance and the new publication.
    assert.equal(
        await AuditLog.countDocuments({
            event: event._id,
            action: "AppealAccepted"
        }),
        1
    );
    const publicationAudits = await AuditLog.find({
        event: event._id,
        action: "CompetitionResultsPublished"
    }).sort({ "after.currentVersion": 1 });
    assert.equal(publicationAudits.length, 2);
    assert.equal(publicationAudits[1].before.currentVersion, 1);
    assert.equal(publicationAudits[1].after.currentVersion, 2);
    assert.equal(publicationAudits[1].details.source, "Appeal");
    assert.equal(publicationAudits[1].details.appealId, appealId);

    // Identical ruling retries replay with no duplicate version,
    // notifications or audit; a different ruling is refused.
    for (const body of [
        rulingBody,
        { ...rulingBody, decision: "Accepted", expectedResultVersion: 2 }
    ]) {
        const replay = await rule(appealId, body);
        assert.equal(replay.status, 200, JSON.stringify(replay.data));
        assert.equal(replay.data.idempotentReplay, true);
        assert.equal(replay.data.result.version, 2);
    }
    for (const body of [
        {
            decision: "Rejected",
            reasons: "On reflection the scores were correct.",
            expectedResultVersion: 2
        },
        { ...rulingBody, certifiedScore: 99 }
    ]) {
        const different = await rule(appealId, body);
        assert.equal(different.status, 409);
        assert.equal(different.data.code, "ALREADY_RULED");
    }
    assert.equal(
        await CompetitionResult.countDocuments({ event: event._id }),
        2
    );
    assert.equal(
        await Notification.countDocuments({
            event: event._id,
            action: { $in: ["AppealRuled", "ResultsRevised"] }
        }),
        1 + expectedRevised.length
    );
    assert.equal(
        await AuditLog.countDocuments({
            event: event._id,
            action: { $in: ["AppealAccepted", "AppealRejected"] }
        }),
        1
    );
    assert.equal((await Appeal.findById(appealId)).rulingHistory.length, 1);
});

test("rejection leaves results intact; unchanged certified score is refused exactly", async () => {
    await setClock(CLOCK);
    const { event, teams } = await buildCompetition([
        {
            name: "Alpha",
            scoreSets: [
                { design: 80, execution: 90, impact: 70 },
                { design: 81, execution: 90, impact: 70 },
                { design: 82, execution: 90, impact: 70 }
            ]
        },
        {
            name: "Bravo",
            scoreSets: [{ design: 90, execution: 80, impact: 80 }]
        }
    ]);
    const [alpha] = teams;
    await publish(event);

    const submitted = await submitAppeal(alpha, captain(alpha).token, {
        criterion: "design",
        grounds: "Our design average should have been higher."
    });
    assert.equal(submitted.status, 201);
    assert.equal(submitted.data.appeal.disputedAverage, "81.00");
    const appealId = submitted.data.appeal.id;

    // 81 is exactly the current design average (243/3).
    const unchanged = await rule(appealId, {
        decision: "Accepted",
        reasons: "Certifying the same average changes nothing.",
        certifiedScore: 81,
        expectedResultVersion: 1
    });
    assert.equal(unchanged.status, 400);
    assert.equal(unchanged.data.code, "CERTIFIED_SCORE_UNCHANGED");
    assert.equal((await Appeal.findById(appealId)).status, "Pending");
    assert.equal(
        await CompetitionResult.countDocuments({ event: event._id }),
        1
    );

    // A certified score only belongs to an acceptance.
    const rejectedWithScore = await rule(appealId, {
        decision: "Rejected",
        reasons: "The scores match the submitted scorecards.",
        certifiedScore: 90,
        expectedResultVersion: 1
    });
    assert.equal(rejectedWithScore.status, 400);
    assert.equal(rejectedWithScore.data.code, "INVALID_CERTIFIED_SCORE");

    const rulingBody = {
        decision: "REJECTED",
        reason: "The scores match the submitted scorecards.",
        expectedResultVersion: 1
    };
    const ruled = await rule(appealId, rulingBody);
    assert.equal(ruled.status, 200, JSON.stringify(ruled.data));
    assert.equal(ruled.data.idempotentReplay, false);
    assert.equal(ruled.data.appeal.status, "Rejected");
    assert.equal(ruled.data.appeal.ruling.certifiedScore, null);
    assert.equal(ruled.data.appeal.ruling.publishedResultVersion, null);
    assert.equal(
        ruled.data.appeal.ruling.reasons,
        "The scores match the submitted scorecards."
    );
    assert.equal(ruled.data.result.version, 1);
    assert.equal(ruled.data.result.rankings[0].teamName, "Bravo");
    assert.equal(
        await CompetitionResult.countDocuments({ event: event._id }),
        1
    );

    const notifications = await Notification.find({
        event: event._id,
        action: { $in: ["AppealRuled", "ResultsRevised"] }
    });
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0].action, "AppealRuled");
    assert.ok(notifications[0].recipient.equals(captain(alpha).user._id));
    assert.equal(notifications[0].details.version, 1);
    assert.equal(
        await AuditLog.countDocuments({
            event: event._id,
            action: "AppealRejected"
        }),
        1
    );
    assert.equal(
        await AuditLog.countDocuments({
            event: event._id,
            action: "CompetitionResultsPublished"
        }),
        1
    );

    const replay = await rule(appealId, {
        decision: "Rejected",
        reasons: "The scores match the submitted scorecards.",
        expectedResultVersion: 1
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.data.idempotentReplay, true);

    const different = await rule(appealId, {
        decision: "Accepted",
        reasons: "Certifying a higher design average instead.",
        certifiedScore: 100,
        expectedResultVersion: 1
    });
    assert.equal(different.status, 409);
    assert.equal(different.data.code, "ALREADY_RULED");
    assert.equal(
        await Notification.countDocuments({
            event: event._id,
            action: "AppealRuled"
        }),
        1
    );
    assert.equal(
        await CompetitionResult.countDocuments({ event: event._id }),
        1
    );
});

test("superseded ruling is refused, then a fresh ruling succeeds and earlier overrides are preserved", async () => {
    await setClock(CLOCK);
    const { event, teams } = await buildCompetition([
        {
            name: "Alpha",
            scoreSets: [{ design: 80, execution: 80, impact: 80 }]
        },
        {
            name: "Bravo",
            scoreSets: [{ design: 85, execution: 85, impact: 85 }]
        },
        {
            name: "Charlie",
            scoreSets: [{ design: 75, execution: 75, impact: 75 }]
        }
    ]);
    const [alpha, bravo] = teams;
    await publish(event);

    const alphaAppeal = await submitAppeal(alpha, captain(alpha).token, {
        criterion: "design",
        grounds: "Our design average was recorded too low."
    });
    const bravoAppeal = await submitAppeal(bravo, captain(bravo).token, {
        criterion: "impact",
        grounds: "Our impact average was recorded too low."
    });
    assert.equal(alphaAppeal.status, 201);
    assert.equal(bravoAppeal.status, 201);

    const bravoRuled = await rule(bravoAppeal.data.appeal.id, {
        decision: "Accepted",
        reasons: "The impact scorecard was transcribed incorrectly.",
        certifiedScore: 100,
        expectedResultVersion: 1
    });
    assert.equal(bravoRuled.status, 200, JSON.stringify(bravoRuled.data));
    assert.equal(bravoRuled.data.result.version, 2);
    assert.equal(bravoRuled.data.result.rankings[0].totalScore, "90.25");

    // Alpha's appeal was reviewed against version 1, now superseded.
    const stale = await rule(alphaAppeal.data.appeal.id, {
        decision: "Accepted",
        reasons: "The design scorecard was transcribed incorrectly.",
        certifiedScore: 100,
        expectedResultVersion: 1
    });
    assert.equal(stale.status, 409);
    assert.equal(stale.data.code, "SUPERSEDED_RANKING");
    assert.equal(stale.data.currentResultVersion, 2);
    assert.equal(
        (await Appeal.findById(alphaAppeal.data.appeal.id)).status,
        "Pending"
    );

    const detail = await call(
        `/api/admin/appeals/${alphaAppeal.data.appeal.id}`,
        { token: admin.token }
    );
    assert.equal(detail.data.currentResult.version, 2);
    assert.equal(detail.data.appeal.currentResultVersion, 2);
    assert.equal(detail.data.appeal.disputedAverage, "80.00");
    assert.equal(detail.data.appeal.currentRank, 2);

    const fresh = await rule(alphaAppeal.data.appeal.id, {
        decision: "Accepted",
        reasons: "The design scorecard was transcribed incorrectly.",
        certifiedScore: 100,
        expectedResultVersion: 2
    });
    assert.equal(fresh.status, 200, JSON.stringify(fresh.data));
    assert.equal(fresh.data.result.version, 3);
    assert.deepEqual(
        fresh.data.result.rankings.map((row) => [
            row.rank,
            row.teamName,
            row.totalScore
        ]),
        [
            [1, "Bravo", "90.25"],
            [2, "Alpha", "84.00"],
            [3, "Charlie", "75.00"]
        ]
    );

    // Bravo's earlier certified override and ruling survive Alpha's
    // later version; every published version stays retrievable.
    const version3 = await CompetitionResult.findOne({
        event: event._id,
        version: 3
    }).lean();
    const bravoRow = version3.rankings.find(
        (row) => row.teamName === "Bravo"
    );
    assert.equal(bravoRow.certifiedOverrides.length, 1);
    assert.equal(bravoRow.certifiedOverrides[0].criterion, "impact");
    assert.equal(bravoRow.certifiedOverrides[0].certifiedScore, 100);
    const alphaRow = version3.rankings.find(
        (row) => row.teamName === "Alpha"
    );
    assert.equal(alphaRow.certifiedOverrides.length, 1);
    assert.equal(alphaRow.certifiedOverrides[0].criterion, "design");

    const storedBravoAppeal = await Appeal.findById(
        bravoAppeal.data.appeal.id
    );
    assert.equal(storedBravoAppeal.status, "Accepted");
    assert.equal(storedBravoAppeal.rulingHistory.length, 1);
    assert.equal(storedBravoAppeal.ruling.publishedResultVersion, 2);

    for (const version of [1, 2, 3]) {
        const result = await call(
            `/api/events/${event._id}/results?version=${version}`
        );
        assert.equal(result.status, 200);
        assert.equal(result.data.result.version, version);
        assert.deepEqual(result.data.result.availableVersions, [1, 2, 3]);
    }
    assert.equal(
        await AuditLog.countDocuments({
            event: event._id,
            action: "AppealAccepted"
        }),
        2
    );
    assert.equal(
        await AuditLog.countDocuments({
            event: event._id,
            action: "CompetitionResultsPublished"
        }),
        3
    );
});

test("simultaneous submissions and rulings record exactly one appeal and one decision", async () => {
    await setClock(CLOCK);
    const { event, teams } = await buildCompetition([
        {
            name: "Alpha",
            scoreSets: [{ design: 80, execution: 80, impact: 80 }]
        },
        {
            name: "Bravo",
            scoreSets: [{ design: 85, execution: 85, impact: 85 }]
        }
    ]);
    const [alpha] = teams;
    await publish(event);
    const body = {
        criterion: "design",
        grounds: "Our design average was recorded too low."
    };

    const submissions = await Promise.all([
        submitAppeal(alpha, captain(alpha).token, body),
        submitAppeal(alpha, captain(alpha).token, body)
    ]);
    assert.deepEqual(
        submissions.map((result) => result.status).sort(),
        [200, 201]
    );
    assert.equal(
        submissions.filter((result) => result.data.idempotentReplay).length,
        1
    );
    assert.equal(
        submissions[0].data.appeal.id,
        submissions[1].data.appeal.id
    );
    assert.equal(await Appeal.countDocuments({ event: event._id }), 1);
    assert.equal(
        await AuditLog.countDocuments({
            event: event._id,
            action: "AppealSubmitted"
        }),
        1
    );
    const appealId = submissions[0].data.appeal.id;

    const rulingBody = {
        decision: "Accepted",
        reasons: "The design scorecard was transcribed incorrectly.",
        certifiedScore: 100,
        expectedResultVersion: 1
    };
    const rulings = await Promise.all([
        rule(appealId, rulingBody),
        rule(appealId, rulingBody)
    ]);
    assert.deepEqual(
        rulings.map((result) => result.status),
        [200, 200]
    );
    assert.equal(
        rulings.filter((result) => result.data.idempotentReplay).length,
        1
    );
    assert.equal(
        await CompetitionResult.countDocuments({ event: event._id }),
        2
    );
    assert.equal(
        await Notification.countDocuments({
            event: event._id,
            action: "AppealRuled"
        }),
        1
    );
    assert.equal(
        await AuditLog.countDocuments({
            event: event._id,
            action: "AppealAccepted"
        }),
        1
    );
    assert.equal((await Appeal.findById(appealId)).rulingHistory.length, 1);

    // Simultaneous different rulings: exactly one decision is recorded.
    const second = await buildCompetition([
        {
            name: "Alpha",
            scoreSets: [{ design: 80, execution: 80, impact: 80 }]
        },
        {
            name: "Bravo",
            scoreSets: [{ design: 85, execution: 85, impact: 85 }]
        }
    ]);
    await publish(second.event);
    const secondAlpha = second.teams[0];
    const secondAppeal = await submitAppeal(
        secondAlpha,
        captain(secondAlpha).token,
        body
    );
    assert.equal(secondAppeal.status, 201);
    const competing = await Promise.all([
        rule(secondAppeal.data.appeal.id, rulingBody),
        rule(secondAppeal.data.appeal.id, {
            decision: "Rejected",
            reasons: "The scores match the submitted scorecards.",
            expectedResultVersion: 1
        })
    ]);
    assert.deepEqual(
        competing.map((result) => result.status).sort(),
        [200, 409]
    );
    assert.equal(
        competing.find((result) => result.status === 409).data.code,
        "ALREADY_RULED"
    );
    const stored = await Appeal.findById(secondAppeal.data.appeal.id);
    assert.equal(stored.rulingHistory.length, 1);
    assert.equal(
        await CompetitionResult.countDocuments({
            event: second.event._id
        }),
        stored.status === "Accepted" ? 2 : 1
    );
    assert.equal(
        await Notification.countDocuments({
            event: second.event._id,
            action: "AppealRuled"
        }),
        1
    );
    assert.equal(
        await AuditLog.countDocuments({
            event: second.event._id,
            action: { $in: ["AppealAccepted", "AppealRejected"] }
        }),
        1
    );
});
