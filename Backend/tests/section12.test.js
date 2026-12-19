import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";

process.env.JWT_SECRET = "section12-test-secret-value";

const { createApp } = await import("../app.js");
const { validateEnvironment } = await import("../utils/environment.js");
const { resetRateLimitBuckets } =
    await import("../middleware/rateLimitMiddleware.js");
const {
    assessmentAccountsFromEnvironment,
    seedAssessmentAccounts
} = await import("../seedAssessmentAccounts.js");
const { default: Festival } = await import("../models/Festival.js");
const { default: User } = await import("../models/User.js");
const { default: Event } = await import("../models/Event.js");
const { default: EventRegistration } =
    await import("../models/EventRegistration.js");
const { default: Invoice } = await import("../models/Invoice.js");
const { default: AuditLog } = await import("../models/AuditLog.js");

let replSet, server, base, admin, organizer;
let counter = 0;

const OPENING = new Date("2027-01-01T09:00:00+05:00");
const CLOSING = new Date("2027-01-05T09:00:00+05:00");
const EARLY = new Date("2027-01-02T09:00:00+05:00");

const call = async (path, { method = "GET", token, body, headers = {} } = {}) => {
    const response = await fetch(`${base}${path}`, {
        method,
        headers: {
            ...(body ? { "Content-Type": "application/json" } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...headers
        },
        body: body ? JSON.stringify(body) : undefined
    });
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    return { status: response.status, data, headers: response.headers };
};
const tokenFor = (user) =>
    jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET);
const makeUser = async (role = "Participant") => {
    counter += 1;
    const user = await User.create({
        name: `Section12 User ${counter}`,
        email: `section12-${counter}@test.local`,
        password: "section12-password",
        role,
        ...(role === "Participant"
            ? { university: "U", division: "B" }
            : {})
    });
    return { user, token: tokenFor(user) };
};

before(async () => {
    replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1, storageEngine: "wiredTiger" }
    });
    await mongoose.connect(replSet.getUri("techfest-test12"));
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

test("health, security headers, JSON 404, CORS and body limits", async () => {
    process.env.RENDER_GIT_COMMIT = "abc123testcommit";
    const health = await call("/api/health");
    assert.equal(health.status, 200);
    assert.equal(health.data.status, "ok");
    assert.equal(health.data.database, "connected");
    assert.equal(health.data.commit, "abc123testcommit");
    assert.equal(health.headers.get("x-powered-by"), null);
    assert.equal(health.headers.get("x-content-type-options"), "nosniff");
    assert.equal(health.headers.get("x-frame-options"), "DENY");
    delete process.env.RENDER_GIT_COMMIT;

    const missing = await call("/api/definitely-not-a-route");
    assert.equal(missing.status, 404);
    assert.equal(missing.data.code, "NOT_FOUND");

    const cors = await call("/api/health", {
        headers: { Origin: "https://evil.example.com" }
    });
    assert.equal(cors.status, 403);
    assert.equal(cors.data.code, "CORS_NOT_ALLOWED");

    const invalid = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not-json"
    });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).code, "INVALID_JSON");

    const large = await call("/api/auth/login", {
        method: "POST",
        body: { email: "a@test.local", password: "x".repeat(120000) }
    });
    assert.equal(large.status, 413);
    assert.equal(large.data.code, "PAYLOAD_TOO_LARGE");
});

test("environment validation reports names, never values", () => {
    assert.deepEqual(validateEnvironment({}), [
        "MONGODB_URI is missing",
        "JWT_SECRET is missing"
    ]);
    const problems = validateEnvironment({
        MONGODB_URI: "https://example.com/db",
        JWT_SECRET: "short",
        PORT: "99999"
    });
    assert.equal(problems.length, 3);
    assert.ok(!problems.join(" ").includes("https://example.com"));
    assert.deepEqual(validateEnvironment({
        MONGODB_URI: "mongodb+srv://cluster.example/db",
        JWT_SECRET: "a-long-enough-test-secret-value",
        PORT: "3000"
    }), []);
});

test("venue, publish and clock identical retries replay without duplicate effects", async () => {
    const venueBody = { code: "S12HALL", name: "Section 12 Hall", capacity: 50 };
    const created = await call("/api/admin/venues", {
        method: "POST", token: admin.token, body: venueBody
    });
    assert.equal(created.status, 201);
    const replay = await call("/api/admin/venues", {
        method: "POST", token: admin.token, body: venueBody
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.data.idempotentReplay, true);
    assert.equal(replay.data.venue._id, created.data.venue._id);
    const conflict = await call("/api/admin/venues", {
        method: "POST", token: admin.token,
        body: { ...venueBody, capacity: 51 }
    });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.data.code, "VENUE_CODE_TAKEN");
    assert.equal(await AuditLog.countDocuments({ action: "VenueCreated", entity: created.data.venue._id }), 1);

    counter += 1;
    const event = await Event.create({
        code: `S12P${counter}`,
        title: "Publish Replay",
        description: "Test",
        format: "Workshop",
        capacity: 5,
        fee: 0,
        openingTime: new Date("2027-01-10T09:00:00+05:00"),
        closingTime: new Date("2027-01-11T09:00:00+05:00"),
        organizer: organizer.user._id,
        isPublished: false
    });
    const published = await call(`/api/organizer/events/${event._id}/publish`, {
        method: "PUT", token: organizer.token
    });
    assert.equal(published.status, 200);
    const publishReplay = await call(`/api/organizer/events/${event._id}/publish`, {
        method: "PUT", token: organizer.token
    });
    assert.equal(publishReplay.status, 200);
    assert.equal(publishReplay.data.idempotentReplay, true);
    assert.equal(await AuditLog.countDocuments({ action: "EventPublished", entity: event._id }), 1);

    const clockReplay = await call("/api/admin/festival-clock", {
        method: "PUT", token: admin.token,
        body: { festivalClock: EARLY.toISOString() }
    });
    assert.equal(clockReplay.status, 200);
    assert.equal(clockReplay.data.idempotentReplay, true);
    assert.equal(clockReplay.data.processing.processedEvents, 0);
});

test("simultaneous last-place registrations confirm one and identical retries replay", async () => {
    counter += 1;
    const event = await Event.create({
        code: `S12R${counter}`,
        title: "Last Place",
        description: "Test",
        format: "Workshop",
        capacity: 1,
        fee: 1000,
        openingTime: OPENING,
        closingTime: CLOSING,
        organizer: organizer.user._id,
        isPublished: true
    });
    const first = await makeUser();
    const second = await makeUser();

    const [a, b] = await Promise.all([
        call("/api/participant/registrations", {
            method: "POST", token: first.token, body: { eventId: event._id }
        }),
        call("/api/participant/registrations", {
            method: "POST", token: second.token, body: { eventId: event._id }
        })
    ]);
    assert.deepEqual([a.status, b.status].sort(), [201, 201]);
    assert.deepEqual(
        [a.data.registration.status, b.data.registration.status].sort(),
        ["Confirmed", "Waiting"]
    );
    assert.equal(await EventRegistration.countDocuments({
        event: event._id, status: "Confirmed"
    }), 1);
    assert.equal(await Invoice.countDocuments({ event: event._id }), 1);

    const winner = a.data.registration.status === "Confirmed"
        ? { person: first, result: a }
        : { person: second, result: b };
    const retry = await call("/api/participant/registrations", {
        method: "POST", token: winner.person.token,
        body: { eventId: event._id }
    });
    assert.equal(retry.status, 200);
    assert.equal(retry.data.idempotentReplay, true);
    assert.equal(
        retry.data.registration.registrationId,
        winner.result.data.registration.registrationId
    );
    assert.equal(await Invoice.countDocuments({ event: event._id }), 1);
});

test("assessment seed refuses weak values and seeds six marked accounts idempotently", async () => {
    const weak = assessmentAccountsFromEnvironment({});
    assert.ok(weak.problems.length >= 12);

    const env = {
        ASSESSMENT_ADMIN_EMAIL: "assess-admin@test.local",
        ASSESSMENT_ADMIN_PASSWORD: "Admin-Assessment-42!",
        ASSESSMENT_ORGANIZER_EMAIL: "assess-organizer@test.local",
        ASSESSMENT_ORGANIZER_PASSWORD: "Organizer-Assessment-42!",
        ASSESSMENT_PARTICIPANT_EMAIL: "assess-participant@test.local",
        ASSESSMENT_PARTICIPANT_PASSWORD: "Participant-Assessment-42!",
        ASSESSMENT_PARTICIPANT_UNIVERSITY: "Assessment University",
        ASSESSMENT_PARTICIPANT_DIVISION: "B",
        ASSESSMENT_JUDGE1_EMAIL: "assess-judge1@test.local",
        ASSESSMENT_JUDGE1_PASSWORD: "Judge-One-Assessment-42!",
        ASSESSMENT_JUDGE2_EMAIL: "assess-judge2@test.local",
        ASSESSMENT_JUDGE2_PASSWORD: "Judge-Two-Assessment-42!",
        ASSESSMENT_JUDGE3_EMAIL: "assess-judge3@test.local",
        ASSESSMENT_JUDGE3_PASSWORD: "Judge-Three-Assessment-42!"
    };
    const first = await seedAssessmentAccounts(env);
    assert.equal(first.length, 6);
    assert.deepEqual(
        first.map((account) => account.role),
        ["Admin", "Organizer", "Participant", "Judge", "Judge", "Judge"]
    );
    const second = await seedAssessmentAccounts(env);
    assert.deepEqual(second.map((a) => a.id), first.map((a) => a.id));
    assert.equal(await User.countDocuments({ isAssessmentAccount: true }), 6);

    const judge = await User.findOne({ email: env.ASSESSMENT_JUDGE1_EMAIL })
        .select("+password");
    assert.equal(await judge.comparePassword(env.ASSESSMENT_JUDGE1_PASSWORD), true);
    assert.notEqual(judge.password, env.ASSESSMENT_JUDGE1_PASSWORD);
});

test("auth rate limiting returns 429 with Retry-After", async () => {
    resetRateLimitBuckets();
    process.env.RATE_LIMIT_IN_TESTS = "true";
    try {
        let limited;
        for (let attempt = 0; attempt < 61; attempt += 1) {
            limited = await call("/api/auth/login", {
                method: "POST",
                body: { email: "nobody@test.local", password: "wrong-password" }
            });
        }
        assert.equal(limited.status, 429);
        assert.equal(limited.data.code, "RATE_LIMITED");
        assert.ok(Number(limited.headers.get("retry-after")) >= 1);
    } finally {
        delete process.env.RATE_LIMIT_IN_TESTS;
        resetRateLimitBuckets();
    }
});
