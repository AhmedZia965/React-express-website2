// Creates or updates the dedicated assessment accounts.
//
// Run this ONLY against the intended database, with every value supplied
// privately through the environment at runtime:
//
//   MONGODB_URI=... \
//   ASSESSMENT_ADMIN_EMAIL=... ASSESSMENT_ADMIN_PASSWORD=... \
//   ASSESSMENT_ORGANIZER_EMAIL=... ASSESSMENT_ORGANIZER_PASSWORD=... \
//   ASSESSMENT_PARTICIPANT_EMAIL=... ASSESSMENT_PARTICIPANT_PASSWORD=... \
//   ASSESSMENT_PARTICIPANT_UNIVERSITY=... ASSESSMENT_PARTICIPANT_DIVISION=B \
//   ASSESSMENT_JUDGE1_EMAIL=... ASSESSMENT_JUDGE1_PASSWORD=... \
//   ASSESSMENT_JUDGE2_EMAIL=... ASSESSMENT_JUDGE2_PASSWORD=... \
//   ASSESSMENT_JUDGE3_EMAIL=... ASSESSMENT_JUDGE3_PASSWORD=... \
//   npm run seed:assessment
//
// Passwords are never printed, logged or written to a file. Re-running
// with the same emails updates those accounts (role, name, marker and
// password), so credentials can be rotated by re-running privately.
// Do not commit real values anywhere; submit them through the private
// assessment channel only.

import dotenv from "dotenv";
import mongoose from "mongoose";
import { pathToFileURL } from "node:url";

import User from "./models/User.js";

const ACCOUNT_DEFINITIONS = [
    {
        key: "ADMIN",
        name: "Assessment Admin",
        role: "Admin"
    },
    {
        key: "ORGANIZER",
        name: "Assessment Organizer",
        role: "Organizer"
    },
    {
        key: "PARTICIPANT",
        name: "Assessment Participant",
        role: "Participant",
        participant: true
    },
    { key: "JUDGE1", name: "Assessment Judge 1", role: "Judge" },
    { key: "JUDGE2", name: "Assessment Judge 2", role: "Judge" },
    { key: "JUDGE3", name: "Assessment Judge 3", role: "Judge" }
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const assessmentAccountsFromEnvironment = (env = process.env) => {
    const problems = [];
    const accounts = [];

    for (const definition of ACCOUNT_DEFINITIONS) {
        const email = env[`ASSESSMENT_${definition.key}_EMAIL`]
            ?.trim()
            .toLowerCase();
        const password = env[`ASSESSMENT_${definition.key}_PASSWORD`];

        if (!email || !EMAIL_PATTERN.test(email)) {
            problems.push(
                `ASSESSMENT_${definition.key}_EMAIL is missing or invalid`
            );
        }
        if (
            typeof password !== "string" ||
            password.trim().length < 12 ||
            /^(password|letmein|assessment|techfest)/i.test(password.trim())
        ) {
            problems.push(
                `ASSESSMENT_${definition.key}_PASSWORD must be at least ` +
                "12 characters and not a predictable value"
            );
        }

        const account = { ...definition, email, password };

        if (definition.participant) {
            account.university =
                env.ASSESSMENT_PARTICIPANT_UNIVERSITY?.trim();
            account.division =
                env.ASSESSMENT_PARTICIPANT_DIVISION?.trim().toUpperCase();
            if (!account.university) {
                problems.push(
                    "ASSESSMENT_PARTICIPANT_UNIVERSITY is missing"
                );
            }
            if (!["A", "B", "C"].includes(account.division)) {
                problems.push(
                    "ASSESSMENT_PARTICIPANT_DIVISION must be A, B or C"
                );
            }
        }

        accounts.push(account);
    }

    const emails = accounts.map((account) => account.email).filter(Boolean);
    if (new Set(emails).size !== emails.length) {
        problems.push("Assessment account emails must all be distinct");
    }

    return { accounts, problems };
};

export const seedAssessmentAccounts = async (env = process.env) => {
    const { accounts, problems } = assessmentAccountsFromEnvironment(env);
    if (problems.length > 0) {
        throw new Error(
            `Assessment seed refused: ${problems.join("; ")}.`
        );
    }

    const results = [];

    for (const account of accounts) {
        let user = await User.findOne({ email: account.email })
            .select("+password");

        if (!user) {
            user = new User({ email: account.email });
        }

        user.name = account.name;
        user.role = account.role;
        user.isAssessmentAccount = true;
        user.password = account.password;
        if (account.participant) {
            user.university = account.university;
            user.division = account.division;
        }

        await user.save();
        results.push({
            role: account.role,
            email: account.email,
            id: user._id.toString()
        });
    }

    return results;
};

const main = async () => {
    dotenv.config();

    if (!process.env.MONGODB_URI?.trim()) {
        console.error(
            "Assessment seed refused: MONGODB_URI is missing."
        );
        process.exit(1);
    }

    // Validate every account before connecting, so a typo cannot leave
    // a half-seeded set of accounts behind.
    const { problems } = assessmentAccountsFromEnvironment();
    if (problems.length > 0) {
        console.error(
            `Assessment seed refused: ${problems.join("; ")}.`
        );
        process.exit(1);
    }

    await mongoose.connect(process.env.MONGODB_URI);
    try {
        const results = await seedAssessmentAccounts();
        for (const result of results) {
            // Emails/roles only. Passwords are never printed.
            console.log(`Assessment ${result.role} ready: ${result.email}`);
        }
    } finally {
        await mongoose.disconnect();
    }
};

if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(process.argv[1]).href
) {
    main().catch((error) => {
        console.error(error.message);
        process.exit(1);
    });
}
