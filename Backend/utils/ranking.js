// Exact rational ranking maths for published competition results.
//
// Criterion averages and weighted totals are kept as reduced
// numerator/denominator pairs so ordering never depends on binary
// floating point. The two-decimal `display` string is derived with
// integer (BigInt) arithmetic, rounding halves up.

export const CRITERIA = ["design", "execution", "impact"];

export const CRITERION_WEIGHTS = {
    design: 20,
    execution: 45,
    impact: 35
};

const gcd = (a, b) => {
    let x = a < 0n ? -a : a;
    let y = b < 0n ? -b : b;
    while (y !== 0n) {
        [x, y] = [y, x % y];
    }
    return x === 0n ? 1n : x;
};

// Floor division for BigInts (the `/` operator truncates toward zero).
const floorDiv = (a, b) => {
    const quotient = a / b;
    return a % b !== 0n && (a < 0n) !== (b < 0n)
        ? quotient - 1n
        : quotient;
};

// Formats numerator/denominator to exactly two decimal places,
// rounding halves up (toward positive infinity on an exact half).
export const displayRational = (numerator, denominator) => {
    const num = BigInt(numerator);
    const den = BigInt(denominator);
    if (den === 0n) {
        throw new Error("A rational value cannot have a zero denominator.");
    }
    const sign = den < 0n ? -1n : 1n;
    const scaledNum = num * sign * 100n;
    const scaledDen = den * sign;
    // Hundredths, rounded half up: floor((2 * scaled + den) / (2 * den)).
    const hundredths = floorDiv(
        2n * scaledNum + scaledDen,
        2n * scaledDen
    );
    const negative = hundredths < 0n;
    const absolute = negative ? -hundredths : hundredths;
    const whole = absolute / 100n;
    const fraction = (absolute % 100n).toString().padStart(2, "0");
    return `${negative ? "-" : ""}${whole.toString()}.${fraction}`;
};

// A reduced rational with its display string. Numerator and denominator
// are plain numbers: score-derived values are far below 2^53.
export const makeRational = (numerator, denominator) => {
    let num = BigInt(numerator);
    let den = BigInt(denominator);
    if (den === 0n) {
        throw new Error("A rational value cannot have a zero denominator.");
    }
    if (den < 0n) {
        num = -num;
        den = -den;
    }
    const divisor = gcd(num, den);
    num /= divisor;
    den /= divisor;
    return {
        numerator: Number(num),
        denominator: Number(den),
        display: displayRational(num, den)
    };
};

// Exact conversion of a certified score, which may be recorded as a
// whole/decimal number, a decimal string, or a rational pair.
export const rationalFromValue = (value) => {
    if (value && typeof value === "object") {
        if (
            Number.isInteger(value.numerator) &&
            Number.isInteger(value.denominator)
        ) {
            return makeRational(value.numerator, value.denominator);
        }
        throw new Error("A certified score must be a number or a rational.");
    }
    const text = String(value).trim();
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
    if (!match) {
        throw new Error("A certified score must be a number or a rational.");
    }
    const [, sign, whole, fraction = ""] = match;
    const denominator = 10n ** BigInt(fraction.length);
    const numerator =
        (BigInt(whole) * denominator + BigInt(fraction || "0")) *
        (sign === "-" ? -1n : 1n);
    return makeRational(numerator, denominator);
};

// Average of whole-number judge scores for one criterion, e.g. the
// three submitted Design scores sum to an exact sum/3 average.
export const criterionAverage = (scores) => {
    if (!Array.isArray(scores) || scores.length === 0) {
        throw new Error("At least one score is required for an average.");
    }
    const sum = scores.reduce((total, score) => {
        if (!Number.isInteger(score)) {
            throw new Error("Judge scores must be whole numbers.");
        }
        return total + score;
    }, 0);
    return makeRational(sum, scores.length);
};

// Weighted total from exact criterion averages:
// Design 20% + Execution 45% + Impact 35%, with no intermediate rounding.
export const weightedTotal = (criterionAverages) => {
    let numerator = 0n;
    let denominator = 1n;
    for (const criterion of CRITERIA) {
        const average = criterionAverages[criterion];
        const termNumerator =
            BigInt(average.numerator) *
            BigInt(CRITERION_WEIGHTS[criterion]);
        const termDenominator = BigInt(average.denominator) * 100n;
        numerator =
            numerator * termDenominator + termNumerator * denominator;
        denominator *= termDenominator;
    }
    return makeRational(numerator, denominator);
};

// Computes one team's criterion averages and weighted total from the
// submitted score sets. A certified override (Section 10 appeal ruling)
// replaces that criterion's average before the total is weighted; the
// latest override for a criterion wins.
export const computeTeamResult = (scoreSets, certifiedOverrides = []) => {
    const criterionAverages = {};
    for (const criterion of CRITERIA) {
        criterionAverages[criterion] = criterionAverage(
            scoreSets.map((scores) => scores[criterion])
        );
    }
    for (const override of certifiedOverrides || []) {
        if (CRITERIA.includes(override?.criterion)) {
            criterionAverages[override.criterion] = rationalFromValue(
                override.certifiedScore
            );
        }
    }
    return {
        criterionAverages,
        weightedTotal: weightedTotal(criterionAverages)
    };
};

const compareRationalDesc = (left, right) => {
    const difference =
        BigInt(right.numerator) * BigInt(left.denominator) -
        BigInt(left.numerator) * BigInt(right.denominator);
    return difference > 0n ? 1 : difference < 0n ? -1 : 0;
};

const compareNullableAsc = (left, right) => {
    if (left === null || left === undefined) {
        return right === null || right === undefined ? 0 : 1;
    }
    if (right === null || right === undefined) return -1;
    return left < right ? -1 : left > right ? 1 : 0;
};

const teamId = (team) =>
    String(
        team.registrationId ??
            team.registration?._id ??
            team.registration ??
            team.id ??
            team._id ??
            ""
    );

// Ranks eligible teams by, in order:
//   1. unrounded weighted total, descending
//   2. unrounded Execution average, descending
//   3. earlier submission sequence, then earlier submission time
//   4. registration id, so the order is always deterministic
// Ranks are consecutive (1, 2, 3, ...); tied teams never share a rank.
// Each input team needs `scoreSets` (or precomputed `criterionAverages`
// and `weightedTotal`) plus submission order fields when available.
export const rankTeams = (teams) => {
    const computed = (teams || []).map((team) => {
        const result =
            team.criterionAverages && team.weightedTotal
                ? {
                      criterionAverages: team.criterionAverages,
                      weightedTotal: team.weightedTotal
                  }
                : computeTeamResult(
                      team.scoreSets || team.scores || [],
                      team.certifiedOverrides || []
                  );
        return { ...team, ...result };
    });

    computed.sort(
        (left, right) =>
            compareRationalDesc(left.weightedTotal, right.weightedTotal) ||
            compareRationalDesc(
                left.criterionAverages.execution,
                right.criterionAverages.execution
            ) ||
            compareNullableAsc(
                left.submissionSequence,
                right.submissionSequence
            ) ||
            compareNullableAsc(
                left.submittedAt
                    ? new Date(left.submittedAt).getTime()
                    : null,
                right.submittedAt
                    ? new Date(right.submittedAt).getTime()
                    : null
            ) ||
            teamId(left).localeCompare(teamId(right))
    );

    return computed.map((team, index) => ({ ...team, rank: index + 1 }));
};
