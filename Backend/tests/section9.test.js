import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";

process.env.JWT_SECRET = "section9-test-secret";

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
const { default: Notification } = await import("../models/Notification.js");
const { default: AuditLog } = await import("../models/AuditLog.js");
const {
    displayRational,
    criterionAverage,
    computeTeamResult,
    rankTeams
} = await import("../utils/ranking.js");

let replSet, server, base, admin, organizer, otherOrganizer, venue;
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
        name: `Section9 User ${counter}`,
        email: `section9-${counter}@test.local`,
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

const makeCompetition = async (judges, overrides = {}) => {
    counter += 1;
    return Event.create({
        code: `S9E${String(counter).padStart(3, "0")}`,
        title: `Section9 Competition ${counter}`,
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

const makeTeam = async (event, members, teamName, submissionSequence = 1) => {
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

// Records submitted evaluations directly, as Section 8's API would.
const seedEvaluations = async (event, team, judges, scoreSets) => {
    for (const [index, judge] of judges.entries()) {
        const scores = scoreSets[index] || scoreSets[0];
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
};

const publish = (event, token = organizer.token) =>
    call(`/api/organizer/events/${event._id}/results/publish`, {
        method: "POST",
        token
    });

const eligibleSetup = async ({ teamCount = 1 } = {}) => {
    const judges = await makeJudges();
    const event = await makeCompetition(judges);
    const teams = [];
    for (let index = 0; index < teamCount; index += 1) {
        const members = await makeMembers();
        teams.push(
            await makeTeam(event, members, `Team ${counter}-${index}`, index + 1)
        );
    }
    await seedAttendance(
        event,
        teams.map((seeded) => ({
            seeded,
            present: seeded.members.slice(0, 3)
        }))
    );
    return { judges, event, teams };
};

before(async () => {
    replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: "wiredTiger" }
    });
    await mongoose.connect(replSet.getUri("techfest-test9"));

    admin = await makeUser("Admin");
    organizer = await makeUser("Organizer");
    otherOrganizer = await makeUser("Organizer");
    venue = await Venue.create({
        code: "HALL09",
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

test("exact rational display rounds halves up without floating point", () => {
    assert.equal(displayRational(1, 8), "0.13"); // 0.125 exactly
    assert.equal(displayRational(2675, 1000), "2.68"); // 2.675 exactly
    assert.equal(displayRational(1, 3), "0.33");
    assert.equal(displayRational(2, 3), "0.67");
    assert.equal(displayRational(0, 3), "0.00");
    assert.equal(displayRational(300, 3), "100.00");
    assert.equal(displayRational(124, 1000), "0.12");
});

test("criterion averages and weighted totals are exact rationals", () => {
    assert.deepEqual(criterionAverage([80, 81, 82]), {
        numerator: 81,
        denominator: 1,
        display: "81.00"
    });
    assert.deepEqual(criterionAverage([90, 90, 91]), {
        numerator: 271,
        denominator: 3,
        display: "90.33"
    });

    // Design 81 x20% + Execution 271/3 x45% + Impact 70 x35% = 81.35
    const result = computeTeamResult([
        { design: 80, execution: 90, impact: 70 },
        { design: 81, execution: 90, impact: 70 },
        { design: 82, execution: 91, impact: 70 }
    ]);
    assert.deepEqual(result.weightedTotal, {
        numerator: 1627,
        denominator: 20,
        display: "81.35"
    });

    // A certified override replaces the criterion average (Section 10).
    const certified = computeTeamResult(
        [
            { design: 80, execution: 90, impact: 70 },
            { design: 81, execution: 90, impact: 70 },
            { design: 82, execution: 91, impact: 70 }
        ],
        [{ criterion: "execution", certifiedScore: 100 }]
    );
    assert.equal(certified.criterionAverages.execution.display, "100.00");
    assert.equal(certified.weightedTotal.display, "85.70");
});

test("ties break by execution average, then submission order; ranks consecutive", () => {
    const all80 = [
        { design: 80, execution: 80, impact: 80 },
        { design: 80, execution: 80, impact: 80 },
        { design: 80, execution: 80, impact: 80 }
    ];
    // Same unrounded total (80) as all80, higher Execution average.
    const executionTieBreak = [
        { design: 79, execution: 81, impact: 78 },
        { design: 79, execution: 81, impact: 79 },
        { design: 80, execution: 82, impact: 79 }
    ];
    const ranked = rankTeams([
        { registration: "later", submissionSequence: 5, scoreSets: all80 },
        {
            registration: "execution",
            submissionSequence: 9,
            scoreSets: executionTieBreak
        },
        { registration: "earlier", submissionSequence: 1, scoreSets: all80 }
    ]);
    assert.deepEqual(
        ranked.map((team) => [team.registration, team.rank]),
        [
            ["execution", 1],
            ["earlier", 2],
            ["later", 3]
        ]
    );
    assert.ok(ranked.every((team) => team.weightedTotal.display === "80.00"));
});

test("publish computes rankings, excludes unqualified, locks, notifies once", async () => {
    const judges = await makeJudges();
    const event = await makeCompetition(judges);
    const membersA = await makeMembers();
    const membersB = await makeMembers();
    const membersC = await makeMembers();
    const membersD = await makeMembers();
    const teamA = await makeTeam(event, membersA, "Alpha", 2);
    const teamB = await makeTeam(event, membersB, "Bravo", 1);
    const teamC = await makeTeam(event, membersC, "Charlie", 3);
    const teamD = await makeTeam(event, membersD, "Delta Excluded", 4);
    await seedAttendance(event, [
        { seeded: teamA, present: membersA.slice(0, 3) },
        { seeded: teamB, present: membersB.slice(0, 3) },
        { seeded: teamC, present: membersC.slice(0, 3) },
        { seeded: teamD, present: membersD.slice(1) }
    ]);
    await seedEvaluations(event, teamA, judges, [
        { design: 80, execution: 90, impact: 70 }
    ]);
    await seedEvaluations(event, teamB, judges, [
        { design: 90, execution: 80, impact: 80 }
    ]);
    await seedEvaluations(event, teamC, judges, [
        { design: 80, execution: 90, impact: 70 },
        { design: 81, execution: 90, impact: 70 },
        { design: 82, execution: 91, impact: 70 }
    ]);

    // Privacy before publication: public and participant reads are 404
    // and expose no averages or totals.
    const publicBefore = await call(`/api/events/${event._id}/results`);
    assert.equal(publicBefore.status, 404);
    assert.equal(publicBefore.data.code, "RESULTS_NOT_PUBLISHED");
    assert.ok(!JSON.stringify(publicBefore.data).includes("totalScore"));

    const ownBefore = await call(
        `/api/participant/registrations/${teamA.entry._id}/result`,
        { token: membersA[1].token }
    );
    assert.equal(ownBefore.status, 404);
    assert.equal(ownBefore.data.code, "RESULTS_NOT_PUBLISHED");
    assert.ok(!JSON.stringify(ownBefore.data).includes("81.00"));

    const listBefore = await call("/api/events/results/competitions");
    assert.ok(
        !listBefore.data.competitions.some(
            (competition) => competition.eventId === event._id.toString()
        )
    );

    // Organizer readiness: ready, counts only.
    const progressBefore = await call(
        `/api/organizer/events/${event._id}/evaluation-progress`,
        { token: organizer.token }
    );
    assert.equal(progressBefore.status, 200);
    assert.equal(progressBefore.data.progress.results.readiness.ready, true);
    assert.equal(
        progressBefore.data.progress.results.resultsPublished,
        false
    );
    assert.ok(!JSON.stringify(progressBefore.data).includes('"design"'));

    const published = await publish(event);
    assert.equal(published.status, 201, JSON.stringify(published.data));
    assert.equal(published.data.idempotentReplay, false);
    assert.equal(published.data.result.version, 1);
    assert.equal(
        new Date(published.data.result.firstPublishedAt).getTime(),
        CLOCK.getTime()
    );
    assert.deepEqual(
        published.data.result.rankings.map((row) => [
            row.rank,
            row.teamName,
            row.totalScore
        ]),
        [
            [1, "Bravo", "82.00"],
            [2, "Charlie", "81.35"],
            [3, "Alpha", "81.00"]
        ]
    );
    assert.deepEqual(published.data.result.rankings[1].criterionAverages, {
        design: "81.00",
        execution: "90.33",
        impact: "70.00"
    });
    assert.equal(published.data.result.excludedTeams.length, 1);
    const excluded = published.data.result.excludedTeams[0];
    assert.equal(excluded.teamName, "Delta Excluded");
    assert.match(excluded.exclusionReason, /captain was absent/);
    assert.equal(excluded.presentCount, 3);
    assert.equal(excluded.requiredPresentCount, 3);
    assert.equal(excluded.captainPresent, false);
    assert.ok(!("rank" in excluded));
    assert.ok(!JSON.stringify(published.data).includes("@test.local"));

    // Snapshot is stored immutably with exact rationals and evaluations.
    const stored = await CompetitionResult.findOne({ event: event._id });
    assert.equal(stored.version, 1);
    assert.equal(stored.source, "Initial");
    assert.equal(stored.rankings[1].weightedTotal.numerator, 1627);
    assert.equal(stored.rankings[1].evaluations.length, 3);
    assert.equal(stored.rankings[1].members.length, 4);
    await assert.rejects(
        CompetitionResult.updateOne(
            { _id: stored._id },
            { $set: { eventTitle: "Changed" } }
        ),
        /immutable/
    );

    // Every qualified member notified exactly once; excluded team not.
    const notifications = await Notification.find({
        event: event._id,
        action: "ResultsPublished"
    });
    assert.equal(notifications.length, 12);
    assert.equal(
        new Set(notifications.map((n) => n.recipient.toString())).size,
        12
    );
    assert.ok(
        notifications.every(
            (n) => !membersD.some((m) => m.user._id.equals(n.recipient))
        )
    );
    assert.ok(!JSON.stringify(notifications).includes("totalScore"));

    const audits = await AuditLog.find({
        event: event._id,
        action: "CompetitionResultsPublished"
    });
    assert.equal(audits.length, 1);
    assert.equal(audits[0].entityType, "CompetitionResult");
    assert.equal(audits[0].after.currentVersion, 1);
    assert.equal(audits[0].occurredAt.getTime(), CLOCK.getTime());
    assert.ok(!JSON.stringify(audits).includes('"design"'));

    // Repeat publish is an idempotent replay: no new version,
    // notifications or audit.
    const replay = await publish(event);
    assert.equal(replay.status, 200);
    assert.equal(replay.data.idempotentReplay, true);
    assert.equal(replay.data.result.version, 1);
    assert.equal(
        await CompetitionResult.countDocuments({ event: event._id }),
        1
    );
    assert.equal(
        await Notification.countDocuments({
            event: event._id,
            action: "ResultsPublished"
        }),
        12
    );
    assert.equal(
        await AuditLog.countDocuments({
            event: event._id,
            action: "CompetitionResultsPublished"
        }),
        1
    );

    // Evaluations are locked: draft, submit and revise all refuse.
    const locked = await Evaluation.find({ event: event._id });
    assert.ok(locked.every((evaluation) => evaluation.isLocked));
    const draftAfter = await call(
        `/api/judge/competitions/${event._id}/teams/${teamA.entry._id}/draft`,
        {
            method: "PUT",
            token: judges[0].token,
            body: { scores: { design: 10 }, expectedEvaluationVersion: 0 }
        }
    );
    assert.equal(draftAfter.status, 409);
    assert.equal(draftAfter.data.code, "EVALUATION_LOCKED");
    const reviseAfter = await call(
        `/api/judge/competitions/${event._id}/teams/${teamA.entry._id}/submit`,
        {
            method: "POST",
            token: judges[0].token,
            body: { scores: { design: 10, execution: 10, impact: 10 }, expectedEvaluationVersion: 0 }
        }
    );
    assert.equal(reviseAfter.status, 409);
    assert.equal(reviseAfter.data.code, "EVALUATION_LOCKED");

    // Judge views reflect publication additively.
    const judgeDetail = await call(`/api/judge/competitions/${event._id}`, {
        token: judges[0].token
    });
    assert.equal(judgeDetail.data.competition.resultsPublished, true);
    assert.equal(judgeDetail.data.competition.resultsVersion, 1);
    assert.equal(judgeDetail.data.competition.evaluationsLocked, true);
    const judgeList = await call("/api/judge/competitions", {
        token: judges[0].token
    });
    const listed = judgeList.data.competitions.find(
        (competition) => competition.id === event._id.toString()
    );
    assert.equal(listed.resultsPublished, true);
    assert.equal(listed.evaluationsLocked, true);

    // Public reads after publication, with version handling.
    const publicAfter = await call(`/api/events/${event._id}/results`);
    assert.equal(publicAfter.status, 200);
    assert.equal(publicAfter.data.result.rankings[0].teamName, "Bravo");
    assert.ok(!JSON.stringify(publicAfter.data).includes("@test.local"));
    assert.ok(!JSON.stringify(publicAfter.data).includes('"members"'));

    const publicList = await call("/api/events/results/competitions");
    const summary = publicList.data.competitions.find(
        (competition) => competition.eventId === event._id.toString()
    );
    assert.equal(summary.currentVersion, 1);
    assert.deepEqual(summary.availableVersions, [1]);
    assert.equal(summary.winner.teamName, "Bravo");

    const invalidVersion = await call(
        `/api/events/${event._id}/results?version=abc`
    );
    assert.equal(invalidVersion.status, 400);
    assert.equal(invalidVersion.data.code, "INVALID_VERSION");
    const missingVersion = await call(
        `/api/events/${event._id}/results?version=99`
    );
    assert.equal(missingVersion.status, 404);
    assert.equal(missingVersion.data.code, "RESULT_VERSION_NOT_FOUND");

    // Participant own result, list, excluded outcome, non-member denial.
    const own = await call(
        `/api/participant/registrations/${teamA.entry._id}/result`,
        { token: membersA[2].token }
    );
    assert.equal(own.status, 200);
    assert.equal(own.data.result.status, "Ranked");
    assert.equal(own.data.result.rank, 3);
    assert.equal(own.data.result.totalScore, "81.00");

    const ownList = await call("/api/participant/results", {
        token: membersA[2].token
    });
    assert.ok(
        ownList.data.results.some(
            (result) => result.eventId === event._id.toString()
        )
    );

    const ownExcluded = await call(
        `/api/participant/registrations/${teamD.entry._id}/result`,
        { token: membersD[1].token }
    );
    assert.equal(ownExcluded.status, 200);
    assert.equal(ownExcluded.data.result.status, "Excluded");
    assert.equal(ownExcluded.data.result.rank, null);
    assert.equal(ownExcluded.data.result.totalScore, null);
    assert.match(ownExcluded.data.result.exclusionReason, /captain/);

    const outsider = await makeUser();
    const denied = await call(
        `/api/participant/registrations/${teamA.entry._id}/result`,
        { token: outsider.token }
    );
    assert.equal(denied.status, 404);
    assert.ok(!JSON.stringify(denied.data).includes("81.00"));

    // Organizer results view.
    const organizerView = await call(
        `/api/organizer/events/${event._id}/results`,
        { token: organizer.token }
    );
    assert.equal(organizerView.status, 200);
    assert.equal(organizerView.data.results.currentVersion, 1);
    assert.equal(organizerView.data.results.versions.length, 1);
    assert.equal(organizerView.data.results.current.rankings.length, 3);

    // A manually seeded appeal version becomes current while version 1
    // stays retrievable exactly as first published.
    const v1 = await CompetitionResult.findOne({
        event: event._id,
        version: 1
    }).lean();
    const { _id, createdAt, updatedAt, __v, ...v1Fields } = v1;
    const reversed = [...v1Fields.rankings]
        .reverse()
        .map((row, index) => ({ ...row, rank: index + 1 }));
    await CompetitionResult.create({
        ...v1Fields,
        version: 2,
        source: "Appeal",
        publishedAt: new Date(CLOCK.getTime() + 3_600_000),
        rankings: reversed
    });

    const current = await call(`/api/events/${event._id}/results`);
    assert.equal(current.data.result.version, 2);
    assert.deepEqual(current.data.result.availableVersions, [1, 2]);
    assert.equal(current.data.result.rankings[0].teamName, "Alpha");

    const original = await call(`/api/events/${event._id}/results?version=1`);
    assert.equal(original.data.result.version, 1);
    assert.equal(original.data.result.isCurrentVersion, false);
    assert.equal(original.data.result.rankings[0].teamName, "Bravo");
    assert.equal(original.data.result.rankings[0].totalScore, "82.00");

    const ownOriginal = await call(
        `/api/participant/registrations/${teamA.entry._id}/result?version=1`,
        { token: membersA[0].token }
    );
    assert.equal(ownOriginal.data.result.rank, 3);
    const ownCurrent = await call(
        `/api/participant/registrations/${teamA.entry._id}/result`,
        { token: membersA[0].token }
    );
    assert.equal(ownCurrent.data.result.rank, 1);
});

test("publish guards: missing evaluations, no qualified, foreign, workshop, attendance, unpublished, cancelled", async () => {
    // Missing evaluations: readiness counts only, no scores.
    {
        const { judges, event, teams } = await eligibleSetup();
        await seedEvaluations(event, teams[0], judges.slice(0, 2), [
            { design: 70, execution: 70, impact: 70 }
        ]);
        const result = await publish(event);
        assert.equal(result.status, 409);
        assert.equal(result.data.code, "MISSING_EVALUATIONS");
        assert.deepEqual(result.data.readiness.missingEvaluations, [
            {
                registrationId: teams[0].entry._id.toString(),
                teamName: teams[0].teamName,
                submittedCount: 2,
                requiredCount: 3,
                missingCount: 1
            }
        ]);
        assert.ok(!JSON.stringify(result.data).includes('"design"'));
        assert.equal(
            await CompetitionResult.countDocuments({ event: event._id }),
            0
        );

        const progress = await call(
            `/api/organizer/events/${event._id}/evaluation-progress`,
            { token: organizer.token }
        );
        assert.equal(progress.data.progress.results.readiness.ready, false);
        assert.equal(
            progress.data.progress.results.readiness.missingEvaluations[0]
                .missingCount,
            1
        );
    }

    // No qualified teams.
    {
        const judges = await makeJudges();
        const event = await makeCompetition(judges);
        const members = await makeMembers();
        const team = await makeTeam(event, members, "Unqualified", 1);
        await seedAttendance(event, [
            { seeded: team, present: members.slice(1) }
        ]);
        const result = await publish(event);
        assert.equal(result.status, 409);
        assert.equal(result.data.code, "NO_QUALIFIED_TEAMS");
    }

    // Foreign organizer cannot publish or read.
    {
        const { judges, event, teams } = await eligibleSetup();
        await seedEvaluations(event, teams[0], judges, [
            { design: 70, execution: 70, impact: 70 }
        ]);
        const foreignPublish = await publish(event, otherOrganizer.token);
        assert.equal(foreignPublish.status, 404);
        const foreignRead = await call(
            `/api/organizer/events/${event._id}/results`,
            { token: otherOrganizer.token }
        );
        assert.equal(foreignRead.status, 404);
        assert.equal(
            await CompetitionResult.countDocuments({ event: event._id }),
            0
        );
    }

    // Workshop.
    {
        const judges = await makeJudges();
        const workshop = await makeCompetition(judges, {
            format: "Workshop",
            assignedJudges: []
        });
        const result = await publish(workshop);
        assert.equal(result.status, 409);
        assert.equal(result.data.code, "WORKSHOP_NOT_SCORED");
    }

    // Attendance not final.
    {
        const judges = await makeJudges();
        const event = await makeCompetition(judges);
        const members = await makeMembers();
        const team = await makeTeam(event, members, "Pending Attendance", 1);
        await seedAttendance(
            event,
            [{ seeded: team, present: members }],
            { finalized: false }
        );
        const result = await publish(event);
        assert.equal(result.status, 409);
        assert.equal(result.data.code, "ATTENDANCE_NOT_FINAL");
    }

    // Unpublished and cancelled competitions are blocked even when
    // otherwise ready.
    for (const [overrides, code] of [
        [{ isPublished: false }, "EVENT_NOT_PUBLISHED"],
        [{ isCancelled: true, cancelledAt: CLOCK }, "EVENT_CANCELLED"]
    ]) {
        const judges = await makeJudges();
        const event = await makeCompetition(judges, overrides);
        const members = await makeMembers();
        const team = await makeTeam(event, members, `Blocked ${code}`, 1);
        await seedAttendance(event, [
            { seeded: team, present: members.slice(0, 3) }
        ]);
        await seedEvaluations(event, team, judges, [
            { design: 70, execution: 70, impact: 70 }
        ]);
        const result = await publish(event);
        assert.equal(result.status, 409);
        assert.ok(
            result.data.blockers.some((blocker) => blocker.code === code),
            JSON.stringify(result.data)
        );
    }
});

test("simultaneous publish creates one version and notifies once", async () => {
    const { judges, event, teams } = await eligibleSetup();
    await seedEvaluations(event, teams[0], judges, [
        { design: 60, execution: 70, impact: 80 }
    ]);

    const results = await Promise.all([publish(event), publish(event)]);
    assert.deepEqual(
        results.map((result) => result.status).sort(),
        [200, 201]
    );
    assert.equal(
        results.filter((result) => result.data.idempotentReplay).length,
        1
    );
    assert.equal(
        await CompetitionResult.countDocuments({ event: event._id }),
        1
    );
    assert.equal(
        await Notification.countDocuments({
            event: event._id,
            action: "ResultsPublished"
        }),
        teams[0].members.length
    );
    assert.equal(
        await AuditLog.countDocuments({
            event: event._id,
            action: "CompetitionResultsPublished"
        }),
        1
    );
});
