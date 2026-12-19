// Environment validation. Values are never logged or returned; only the
// names of missing/invalid variables are reported so deployment logs can
// point at the misconfiguration without leaking secrets.

const PLACEHOLDER_PATTERN =
    /^(<.*>|change[-_ ]?me|replace[-_ ]?me|your[-_ ].*|example.*|placeholder.*)$/i;

export const validateEnvironment = (env = process.env) => {
    const problems = [];

    const mongoUri = env.MONGODB_URI?.trim();
    if (!mongoUri) {
        problems.push("MONGODB_URI is missing");
    } else if (!/^mongodb(\+srv)?:\/\//.test(mongoUri)) {
        problems.push("MONGODB_URI must start with mongodb:// or mongodb+srv://");
    }

    const jwtSecret = env.JWT_SECRET?.trim();
    if (!jwtSecret) {
        problems.push("JWT_SECRET is missing");
    } else if (PLACEHOLDER_PATTERN.test(jwtSecret)) {
        problems.push("JWT_SECRET is still a placeholder value");
    } else if (jwtSecret.length < 16) {
        problems.push("JWT_SECRET must be at least 16 characters (32+ recommended)");
    }

    if (env.PORT !== undefined && env.PORT !== "") {
        const port = Number(env.PORT);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
            problems.push("PORT must be a whole number between 1 and 65535");
        }
    }

    return problems;
};

export const requireJwtSecret = (env = process.env) => {
    const secret = env.JWT_SECRET?.trim();
    if (!secret || PLACEHOLDER_PATTERN.test(secret) || secret.length < 16) {
        const error = new Error(
            "JWT_SECRET is missing or too weak; refusing to issue or verify tokens."
        );
        error.code = "SERVER_CONFIGURATION_ERROR";
        throw error;
    }
    return secret;
};

export default validateEnvironment;
