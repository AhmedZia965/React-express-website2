import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";

process.env.JWT_SECRET = "section8-test-secret";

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
const { default: AuditLog } = await import("../models/AuditLog.js");

let replSet, server, base, admin, organizer, venue;
let counter = 0;

const OPENING = new Date("2027-01-01T09:00:00+05:00");
const CLOSING = new Date("2027-01-05T09:00:00+05:00");
const CLOCK = new Date("2027-01-10T12:00:00+05:00");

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
        name: `Section8 User ${counter}`,
        email: `section8-${counter}@test.local`,
        password: "hashed-test-password",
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

const makeCompetition = async (judges, overrides = {}) => {
    counter += 1;
    return Event.create({
        code: `S8E${String(counter).padStart(3, "0")}`,
        title: `Section8 Competition ${counter}`,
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
        assignedJudges: judges.map((judge) => judge.user._id),
        ...overrides
    });
};

const makeTeam = async (event, members, teamName) => {
    counter += 1;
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
        submittedAt: OPENING,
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

const seedAttendance = async (event, seededTeams, { finalized = true } = {}) =>
    Attendance.create({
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
        entries: seededTeams.map(({ seeded, present }) => {
            const presentCount = present.length;
            const required = Math.ceil(seeded.members.length * 0.75);
            const captainPresent = present.includes(seeded.members[0]);
            const eligible =
                finalized && captainPresent && presentCount >= required;
            return {
                registration: seeded.entry._id,
                invoice: seeded.invoice._id,
                entryType: "Team",
                teamName: seeded.teamName,
                originalCaptain: seeded.members[0].user._id,
                submittedRosterSize: seeded.members.length,
                members: seeded.members.map((member) => ({
                    participant: member.user._id,
                    name: member.user.name,
                    email: member.user.email,
                    status: !finalized
                        ? "Pending"
                        : present.includes(member)
                          ? "Present"
                          : "Absent"
                })),
                eligibilityStatus: !finalized
                    ? "Pending"
                    : eligible
                      ? "Eligible"
                      : "Excluded",
                exclusionReason:
                    finalized && !eligible
                        ? captainPresent
                            ? `Only ${presentCount} of ${seeded.members.length} original team members were present; at least ${required} were required.`
                            : "The original captain was absent."
                        : null,
                presentCount: finalized ? presentCount : null,
                requiredPresentCount: required,
                captainPresent: finalized ? captainPresent : null
            };
        }),
        isFinalized: finalized,
        finalizedBy: finalized ? organizer.user._id : null,
        finalizedAt: finalized ? CLOCK : null
    });

const draft = (event, team, judge, scores, expectedEvaluationVersion = 0) =>
    call(
        `/api/judge/competitions/${event._id}/teams/${team.entry._id}/draft`,
        {
            method: "PUT",
            token: judge.token,
            body: { scores, expectedEvaluationVersion }
        }
    );

const submit = (event, team, judge, scores, expectedEvaluationVersion = 0) =>
    call(
        `/api/judge/competitions/${event._id}/teams/${team.entry._id}/submit`,
        {
            method: "POST",
            token: judge.token,
            body: { scores, expectedEvaluationVersion }
        }
    );

before(async () => {
    replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: "wiredTiger" }
    });
    await mongoose.connect(replSet.getUri("techfest-test8"));

    admin = await makeUser("Admin");
    organizer = await makeUser("Organizer");
    venue = await Venue.create({
        code: "HALL01",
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

test("assigned-only access, eligible/excluded teams, workshop not scored", async () => {
    const judges = await makeJudges();
    const outsiderJudge = await makeUser("Judge");
    const participant = await makeUser();
    const event = await makeCompetition(judges);
    const membersA = [await makeUser(), await makeUser(), await makeUser(), await makeUser()];
    const membersB = [await makeUser(), await makeUser(), await makeUser(), await makeUser()];
    const eligible = await makeTeam(event, membersA, "Eligible Team");
    const excluded = await makeTeam(event, membersB, "Excluded Team");
    await seedAttendance(event, [
        { seeded: eligible, present: membersA.slice(0, 3) },
        { seeded: excluded, present: membersB.slice(1) }
    ]);

    const profile = await call("/api/judge/profile", {
        token: judges[0].token
    });
    assert.equal(profile.status, 200);
    assert.equal(profile.data.user.role, "Judge");

    const list = await call("/api/judge/competitions", {
        token: judges[0].token
    });
    assert.equal(list.status, 200);
    assert.ok(
        list.data.competitions.some(
            (competition) => competition.id === event._id.toString()
        )
    );

    const detail = await call(`/api/judge/competitions/${event._id}`, {
        token: judges[0].token
    });
    assert.equal(detail.status, 200);
    assert.equal(detail.data.competition.eligibleTeams.length, 1);
    assert.equal(
        detail.data.competition.eligibleTeams[0].teamName,
        "Eligible Team"
    );
    assert.equal(detail.data.competition.excludedTeams.length, 1);
    assert.match(
        detail.data.competition.excludedTeams[0].exclusionReason,
        /captain was absent/
    );
    assert.equal(detail.data.competition.progress.eligibleTeamCount, 1);
    assert.ok(!JSON.stringify(detail.data).includes("@test.local"));

    const unassigned = await call(`/api/judge/competitions/${event._id}`, {
        token: outsiderJudge.token
    });
    assert.equal(unassigned.status, 403);
    assert.equal(unassigned.data.code, "NOT_ASSIGNED");

    const participantAccess = await call("/api/judge/competitions", {
        token: participant.token
    });
    assert.equal(participantAccess.status, 403);

    const organizerAccess = await call("/api/judge/competitions", {
        token: organizer.token
    });
    assert.equal(organizerAccess.status, 403);

    const excludedSubmit = await submit(event, excluded, judges[0], {
        design: 10,
        execution: 10,
        impact: 10
    });
    assert.equal(excludedSubmit.status, 409);
    assert.equal(excludedSubmit.data.code, "TEAM_NOT_ELIGIBLE");

    const workshop = await makeCompetition(judges, { format: "Workshop" });
    const workshopDetail = await call(
        `/api/judge/competitions/${workshop._id}`,
        { token: judges[0].token }
    );
    assert.equal(workshopDetail.status, 409);
    assert.equal(workshopDetail.data.code, "WORKSHOP_NOT_SCORED");
});

test("attendance must be final before draft or submission", async () => {
    const judges = await makeJudges();
    const event = await makeCompetition(judges);
    const members = [await makeUser(), await makeUser()];
    const team = await makeTeam(event, members, "Pending Team");
    await seedAttendance(event, [{ seeded: team, present: members }], {
        finalized: false
    });

    const detail = await call(`/api/judge/competitions/${event._id}`, {
        token: judges[0].token
    });
    assert.equal(detail.data.competition.canEvaluate, false);
    assert.equal(detail.data.competition.eligibleTeams.length, 0);

    const draftResult = await draft(event, team, judges[0], { design: 50 });
    assert.equal(draftResult.status, 409);
    assert.equal(draftResult.data.code, "ATTENDANCE_NOT_FINAL");

    const submitResult = await submit(event, team, judges[0], {
        design: 50,
        execution: 50,
        impact: 50
    });
    assert.equal(submitResult.status, 409);
    assert.equal(submitResult.data.code, "ATTENDANCE_NOT_FINAL");
});

test("partial private draft, submission, revision versions and idempotent retry", async () => {
    const judges = await makeJudges();
    const event = await makeCompetition(judges);
    const members = [await makeUser(), await makeUser(), await makeUser(), await makeUser()];
    const team = await makeTeam(event, members, "Scored Team");
    await seedAttendance(event, [
        { seeded: team, present: members.slice(0, 3) }
    ]);

    const partial = await draft(event, team, judges[0], { design: 80 });
    assert.equal(partial.status, 200);
    assert.equal(partial.data.evaluation.status, "Draft");
    assert.equal(partial.data.evaluation.draftScores.design, 80);
    assert.equal(partial.data.evaluation.draftScores.execution, null);

    // Another judge sees neither the draft nor any score.
    const otherDetail = await call(`/api/judge/competitions/${event._id}`, {
        token: judges[1].token
    });
    const otherTeam = otherDetail.data.competition.eligibleTeams[0];
    assert.equal(otherTeam.evaluation.status, "NotStarted");
    assert.equal(otherTeam.evaluation.draftScores, null);
    assert.equal(otherTeam.evaluation.submittedScores, null);

    const incomplete = await submit(event, team, judges[0], {
        design: 80,
        execution: 90
    });
    assert.equal(incomplete.status, 400);
    assert.equal(incomplete.data.code, "INCOMPLETE_SCORES");

    for (const scores of [
        { design: -1, execution: 50, impact: 50 },
        { design: 101, execution: 50, impact: 50 },
        { design: 50.5, execution: 50, impact: 50 }
    ]) {
        const invalid = await submit(event, team, judges[0], scores);
        assert.equal(invalid.status, 400);
        assert.equal(invalid.data.code, "INVALID_SCORES");
    }

    const versionAfterDraft = partial.data.evaluation.evaluationVersion;
    const submitted = await submit(
        event,
        team,
        judges[0],
        { design: 0, execution: 100, impact: 75 },
        versionAfterDraft
    );
    assert.equal(submitted.status, 200);
    assert.equal(submitted.data.evaluation.version, 1);
    assert.equal(
        new Date(submitted.data.evaluation.submittedAt).getTime(),
        CLOCK.getTime()
    );

    const retry = await submit(event, team, judges[0], {
        design: 0,
        execution: 100,
        impact: 75
    });
    assert.equal(retry.status, 200);
    assert.equal(retry.data.idempotentReplay, true);
    assert.equal(retry.data.evaluation.historyCount, 1);

    // An unfinished revision draft never replaces the submitted score.
    const revisionDraft = await draft(
        event,
        team,
        judges[0],
        { design: 60 },
        submitted.data.evaluation.evaluationVersion
    );
    assert.equal(revisionDraft.status, 200);
    const detail = await call(`/api/judge/competitions/${event._id}`, {
        token: judges[0].token
    });
    const ownTeam = detail.data.competition.eligibleTeams[0];
    assert.equal(ownTeam.evaluation.submittedScores.design, 0);
    assert.equal(ownTeam.evaluation.draftScores.design, 60);
    assert.equal(detail.data.competition.progress.submittedCount, 1);

    const stale = await submit(
        event,
        team,
        judges[0],
        { design: 61, execution: 100, impact: 75 },
        submitted.data.evaluation.evaluationVersion
    );
    assert.equal(stale.status, 409);
    assert.equal(stale.data.code, "STALE_EVALUATION_VERSION");
    assert.ok(stale.data.currentEvaluation);

    const revised = await submit(
        event,
        team,
        judges[0],
        { design: 60, execution: 100, impact: 75 },
        revisionDraft.data.evaluation.evaluationVersion
    );
    assert.equal(revised.status, 200);
    assert.equal(revised.data.evaluation.version, 2);
    assert.equal(revised.data.evaluation.historyCount, 2);

    const history = await call(
        `/api/judge/competitions/${event._id}/teams/${team.entry._id}/evaluation`,
        { token: judges[0].token }
    );
    assert.equal(history.status, 200);
    assert.deepEqual(
        history.data.history.map((version) => version.version),
        [1, 2]
    );
    assert.equal(
        history.data.history[0].submittedBy,
        judges[0].user._id.toString()
    );
    assert.equal(
        new Date(history.data.history[1].submittedAt).getTime(),
        CLOCK.getTime()
    );

    const audits = await AuditLog.find({ event: event._id });
    assert.deepEqual(
        audits.map((audit) => audit.action).sort(),
        ["EvaluationRevised", "EvaluationSubmitted"]
    );
    assert.ok(!JSON.stringify(audits).includes('"design"'));
});

test("assignments fixed after first submission; organizer progress has counts only", async () => {
    const judges = await makeJudges();
    const replacement = await makeUser("Judge");
    const event = await makeCompetition(judges);
    const members = [await makeUser(), await makeUser()];
    const team = await makeTeam(event, members, "Fixed Panel Team");
    await seedAttendance(event, [{ seeded: team, present: members }]);

    const first = await submit(event, team, judges[0], {
        design: 70,
        execution: 80,
        impact: 90
    });
    assert.equal(first.status, 200);

    const swap = await call(
        `/api/organizer/events/${event._id}/schedule`,
        {
            method: "PUT",
            token: organizer.token,
            body: {
                festivalDay: 1,
                venueId: venue._id.toString(),
                sessionStart: "09:00",
                sessionEnd: "10:30",
                expectedScheduleVersion: 1,
                judgeIds: [
                    judges[0].user._id.toString(),
                    judges[1].user._id.toString(),
                    replacement.user._id.toString()
                ]
            }
        }
    );
    assert.equal(swap.status, 409);
    assert.match(swap.data.message, /assignments are fixed/);

    let progress = await call(
        `/api/organizer/events/${event._id}/evaluation-progress`,
        { token: organizer.token }
    );
    assert.equal(progress.status, 200);
    assert.equal(progress.data.progress.assignmentsFixed, true);
    assert.equal(progress.data.progress.submittedSubmissions, 1);
    assert.equal(progress.data.progress.expectedSubmissions, 3);
    assert.equal(progress.data.progress.readyForPublication, false);
    assert.ok(!JSON.stringify(progress.data).includes('"design"'));
    assert.ok(!JSON.stringify(progress.data).includes("submittedScores"));

    await submit(event, team, judges[1], {
        design: 71,
        execution: 81,
        impact: 91
    });
    await submit(event, team, judges[2], {
        design: 72,
        execution: 82,
        impact: 92
    });

    progress = await call(
        `/api/organizer/events/${event._id}/evaluation-progress`,
        { token: organizer.token }
    );
    assert.equal(progress.data.progress.submittedSubmissions, 3);
    assert.equal(progress.data.progress.readyForPublication, true);
});

test("simultaneous identical submissions record one version", async () => {
    const judges = await makeJudges();
    const event = await makeCompetition(judges);
    const members = [await makeUser(), await makeUser()];
    const team = await makeTeam(event, members, "Race Team");
    await seedAttendance(event, [{ seeded: team, present: members }]);

    const scores = { design: 55, execution: 65, impact: 75 };
    const results = await Promise.all([
        submit(event, team, judges[0], scores),
        submit(event, team, judges[0], scores)
    ]);
    assert.deepEqual(
        results.map((result) => result.status).sort(),
        [200, 200]
    );
    assert.equal(
        results.filter((result) => result.data.idempotentReplay).length,
        1
    );

    const evaluations = await Evaluation.find({ event: event._id });
    assert.equal(evaluations.length, 1);
    assert.equal(evaluations[0].submissionHistory.length, 1);
    const audits = await AuditLog.find({
        event: event._id,
        action: "EvaluationSubmitted"
    });
    assert.equal(audits.length, 1);
});
