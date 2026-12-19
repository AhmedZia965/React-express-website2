import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import {
    getAdminAppeal,
    getAdminAppeals,
    ruleAdminAppeal
} from '../../Services/AdminApi/adminService';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import './Payments.css';
import './Appeals.css';

function formatDate(date) {
    if (!date) return 'Not available';
    return new Date(date).toLocaleString('en-PK', {
        timeZone: 'Asia/Karachi',
        dateStyle: 'medium',
        timeStyle: 'short'
    });
}

// Published scores arrive as two-decimal strings; show them as published.
const formatScore = (value) => {
    if (value === null || value === undefined || value === '') return '—';

    return typeof value === 'number' ? value.toFixed(2) : String(value);
};

const normalize = (value) =>
    String(value || '').toLowerCase().replace(/[^a-z]/g, '');

const criterionLabel = (criterion) => {
    const value = String(criterion || '').trim();

    return value
        ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase()
        : 'Not available';
};

const serverMessageOf = (err, fallback) =>
    err.response?.data?.message ||
    (typeof err.response?.data?.error === 'string'
        ? err.response.data.error
        : '') ||
    fallback;

const isPendingAppeal = (appeal) =>
    Boolean(appeal) &&
    !appeal.ruling &&
    !['accepted', 'rejected', 'ruled', 'closed'].includes(
        normalize(appeal.status)
    );

// Same Zod + react-hook-form pattern as Refunds/Payments forms. The
// certified score is required only when accepting; the "must differ"
// check is applied client-side only when the disputed average is an
// exact whole number, and the server remains the final authority.
const rulingSchema = (disputedAverage) =>
    z.object({
        decision: z.enum(['Accepted', 'Rejected'], {
            message: 'Please choose whether to accept or reject this appeal.'
        }),
        reasons: z.string()
            .trim()
            .min(5, 'Ruling reasons must be at least 5 characters.'),
        certifiedScore: z.string().optional()
    }).superRefine((data, context) => {
        if (data.decision !== 'Accepted') return;

        const rawScore = String(data.certifiedScore || '').trim();

        if (!rawScore) {
            context.addIssue({
                code: 'custom',
                path: ['certifiedScore'],
                message:
                    'A certified score is required when accepting an appeal.'
            });
            return;
        }

        if (!/^\d+$/.test(rawScore) || Number(rawScore) > 100) {
            context.addIssue({
                code: 'custom',
                path: ['certifiedScore'],
                message:
                    'Certified score must be a whole number between 0 and 100.'
            });
            return;
        }

        const disputed = Number(disputedAverage);

        if (
            Number.isFinite(disputed) &&
            Number.isInteger(disputed) &&
            Number(rawScore) === disputed
        ) {
            context.addIssue({
                code: 'custom',
                path: ['certifiedScore'],
                message:
                    `Certified score must differ from the disputed ` +
                    `average of ${disputed}.`
            });
        }
    });

function RulingForm({ appeal, expectedResultVersion, submitting, onRule }) {
    const {
        register,
        handleSubmit,
        control,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(rulingSchema(appeal.disputedAverage)),
        defaultValues: { decision: '', reasons: '', certifiedScore: '' }
    });

    const decision = useWatch({ control, name: 'decision' });
    const versionKnown =
        expectedResultVersion !== null &&
        expectedResultVersion !== undefined;

    return (
        <form
            className="appeals-form"
            onSubmit={handleSubmit(onRule)}
        >
            <h3>Rule on this appeal</h3>

            <label>
                Decision
                <select {...register('decision')}>
                    <option value="">Select a decision</option>
                    <option value="Accepted">Accept appeal</option>
                    <option value="Rejected">Reject appeal</option>
                </select>
                {errors.decision && (
                    <span className="form-error">
                        {errors.decision.message}
                    </span>
                )}
            </label>

            <label>
                Certified {criterionLabel(appeal.criterion)} score
                {' '}(required only when accepting)
                <input
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    placeholder={
                        `Whole number 0-100, different from the ` +
                        `disputed average ${formatScore(appeal.disputedAverage)}`
                    }
                    disabled={decision === 'Rejected'}
                    {...register('certifiedScore')}
                />
                {errors.certifiedScore && (
                    <span className="form-error">
                        {errors.certifiedScore.message}
                    </span>
                )}
            </label>

            <label>
                Ruling reasons
                <textarea
                    rows="4"
                    placeholder="Reasons recorded with this ruling and shown to the team."
                    {...register('reasons')}
                />
                {errors.reasons && (
                    <span className="form-error">
                        {errors.reasons.message}
                    </span>
                )}
            </label>

            <p className="appeals-note">
                {versionKnown
                    ? `This ruling is recorded against published ` +
                      `version ${expectedResultVersion}. If a newer ` +
                      `version is published first, you will be asked ` +
                      `to review the fresh ranking before ruling.`
                    : 'The current published version could not be ' +
                      'confirmed. Reload this appeal before ruling.'}
            </p>

            <button type="submit" disabled={submitting || !versionKnown}>
                {submitting ? 'Recording ruling…' : 'Record Ruling'}
            </button>
        </form>
    );
}

function Appeals() {
    const [appeals, setAppeals] = useState([]);
    const [count, setCount] = useState(null);
    const [status, setStatus] = useState('');
    const [search, setSearch] = useState('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [selectedId, setSelectedId] = useState(null);
    const [detail, setDetail] = useState(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState('');
    const [message, setMessage] = useState('');
    const [warning, setWarning] = useState('');
    const [ruleError, setRuleError] = useState('');
    const [submitting, setSubmitting] = useState(false);

    const detailRef = useRef(null);
    const selectedRef = useRef(null);

    const fetchAppeals = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const data = await getAdminAppeals({
                status: status || undefined,
                q: search.trim() || undefined
            });
            setAppeals(data.appeals || []);
            setCount(
                data.count !== null && data.count !== undefined
                    ? data.count
                    : (data.appeals || []).length
            );
        } catch (err) {
            setError(serverMessageOf(err, 'Failed to retrieve appeals.'));
        } finally {
            setLoading(false);
        }
    }, [status, search]);

    useEffect(() => {
        const timer = setTimeout(fetchAppeals, 300);
        return () => clearTimeout(timer);
    }, [fetchAppeals]);

    const loadDetail = useCallback(async (appealId) => {
        setDetailLoading(true);
        setDetailError('');
        try {
            const data = await getAdminAppeal(appealId);

            if (selectedRef.current === appealId) {
                setDetail(data);
            }
        } catch (err) {
            if (selectedRef.current === appealId) {
                setDetailError(
                    serverMessageOf(err, 'Failed to retrieve this appeal.')
                );
            }
        } finally {
            if (selectedRef.current === appealId) {
                setDetailLoading(false);
            }
        }
    }, []);

    const selectAppeal = (appealId) => {
        selectedRef.current = appealId;
        setSelectedId(appealId);
        setDetail(null);
        setMessage('');
        setWarning('');
        setRuleError('');
        loadDetail(appealId);
        requestAnimationFrame(() => {
            detailRef.current?.scrollIntoView({
                behavior: 'smooth',
                block: 'start'
            });
        });
    };

    const closeDetail = () => {
        selectedRef.current = null;
        setSelectedId(null);
        setDetail(null);
        setDetailError('');
        setMessage('');
        setWarning('');
        setRuleError('');
    };

    const handleRule = async (data) => {
        const appeal = detail?.appeal;

        if (!appeal) return;

        const expectedResultVersion =
            appeal.currentResultVersion ??
            detail.currentResult?.version ??
            null;

        setSubmitting(true);
        setMessage('');
        setWarning('');
        setRuleError('');
        try {
            const response = await ruleAdminAppeal(appeal.id, {
                decision: data.decision,
                reasons: data.reasons.trim(),
                ...(data.decision === 'Accepted'
                    ? { certifiedScore: Number(data.certifiedScore) }
                    : {}),
                expectedResultVersion
            });

            setMessage(
                response.idempotentReplay
                    ? 'This ruling was already recorded; no duplicate ' +
                      'was created.'
                    : response.message ||
                      `Appeal ${data.decision.toLowerCase()} and ` +
                          'the ruling has been recorded.'
            );
            await loadDetail(appeal.id);
            fetchAppeals();
        } catch (err) {
            const responseData = err.response?.data || {};
            const code = String(
                responseData.code || responseData.errorCode || ''
            );

            if (
                err.response?.status === 409 &&
                code === 'SUPERSEDED_RANKING'
            ) {
                // The ranking moved under this review: reload the
                // fresh detail and make the admin review it before
                // ruling again against the new version.
                setWarning(
                    'The published ranking has changed since you ' +
                    'loaded this appeal' +
                    (responseData.currentResultVersion !== null &&
                    responseData.currentResultVersion !== undefined
                        ? ` (now version ${responseData.currentResultVersion})`
                        : '') +
                    '. Your ruling was not recorded. Please review ' +
                    'the fresh result below before ruling again.'
                );
                await loadDetail(appeal.id);
                fetchAppeals();
            } else if (err.response?.status === 409) {
                setRuleError(
                    serverMessageOf(
                        err,
                        'This appeal can no longer be ruled on as loaded.'
                    )
                );
                await loadDetail(appeal.id);
                fetchAppeals();
            } else {
                setRuleError(
                    serverMessageOf(err, 'Failed to record the ruling.')
                );
            }
        } finally {
            setSubmitting(false);
        }
    };

    const detailAppeal = detail?.appeal || null;
    const appealWindow = detail?.appealWindow || {};
    const currentResult = detail?.currentResult || null;
    const expectedResultVersion =
        detailAppeal?.currentResultVersion ??
        currentResult?.version ??
        null;
    const ruling = detailAppeal?.ruling || null;
    const rulingVersion =
        ruling?.publishedResultVersion ?? expectedResultVersion;

    return (
        <>
            <Navbar />
            <main className="admin-dashboard">
                <section className="admin-welcome">
                    <div className="admin-welcome-content">
                        <div>
                            <h1>Appeals</h1>
                            <p>
                                Team appeals against published criterion
                                averages. Accepting an appeal certifies a
                                corrected score and publishes a new
                                results version; rejecting it leaves the
                                published ranking unchanged.
                            </p>
                        </div>
                    </div>
                    <div className="admin-welcome-actions">
                        <Link to="/results" className="payments-back-button">
                            Public Results
                        </Link>
                    </div>
                </section>

                <section className="payments-content">
                    {error && <div className="admin-error">{error}</div>}

                    <div className="payments-history-filters">
                        <div className="payments-filter-group">
                            <label htmlFor="appeals-status">Status</label>
                            <select
                                id="appeals-status"
                                value={status}
                                onChange={(event) =>
                                    setStatus(event.target.value)
                                }
                            >
                                <option value="">All appeals</option>
                                <option value="Pending">Pending</option>
                                <option value="Accepted">Accepted</option>
                                <option value="Rejected">Rejected</option>
                            </select>
                        </div>
                        <div className="payments-filter-group payments-filter-search">
                            <label htmlFor="appeals-search">Search</label>
                            <input
                                id="appeals-search"
                                type="search"
                                value={search}
                                onChange={(event) =>
                                    setSearch(event.target.value)
                                }
                                placeholder="Search event, team, captain or criterion"
                            />
                        </div>
                    </div>

                    {selectedId && (
                        <section
                            className="appeals-card appeals-detail"
                            ref={detailRef}
                            aria-label="Appeal detail"
                        >
                            <div className="appeals-card-header">
                                <h2>Appeal Detail</h2>
                                <button
                                    type="button"
                                    className="appeals-close-button"
                                    onClick={closeDetail}
                                >
                                    Close
                                </button>
                            </div>

                            {message && (
                                <div className="payments-success">
                                    {message}
                                </div>
                            )}
                            {warning && (
                                <div
                                    className="appeals-warning"
                                    role="alert"
                                >
                                    {warning}
                                </div>
                            )}
                            {ruleError && (
                                <div className="admin-error" role="alert">
                                    {ruleError}
                                </div>
                            )}

                            {detailLoading && !detailAppeal ? (
                                <p>Loading appeal…</p>
                            ) : detailError && !detailAppeal ? (
                                <>
                                    <div className="admin-error">
                                        {detailError}
                                    </div>
                                    <button
                                        type="button"
                                        className="appeals-view-button"
                                        onClick={() =>
                                            loadDetail(selectedId)
                                        }
                                    >
                                        Try Again
                                    </button>
                                </>
                            ) : detailAppeal ? (
                                <>
                                    {detailLoading && (
                                        <p className="appeals-note">
                                            Refreshing appeal…
                                        </p>
                                    )}

                                    <div className="appeals-card-header">
                                        <div>
                                            <h3>
                                                {detailAppeal.eventTitle ||
                                                    'Competition'}{' '}
                                                ({detailAppeal.eventCode || '—'})
                                            </h3>
                                            <p>
                                                Team:{' '}
                                                <strong>
                                                    {detailAppeal.teamName ||
                                                        '—'}
                                                </strong>
                                                {' · '}Criterion:{' '}
                                                <strong>
                                                    {criterionLabel(
                                                        detailAppeal.criterion
                                                    )}
                                                </strong>
                                            </p>
                                            <p>
                                                Captain:{' '}
                                                {detailAppeal.appellant?.name ||
                                                    '—'}
                                                {detailAppeal.appellant?.email
                                                    ? ` (${detailAppeal.appellant.email})`
                                                    : ''}
                                            </p>
                                        </div>
                                        <span
                                            className={`appeals-status ${normalize(detailAppeal.status)}`}
                                        >
                                            {detailAppeal.status || 'Pending'}
                                        </span>
                                    </div>

                                    <div className="appeals-details">
                                        <div>
                                            <span>Submitted</span>
                                            <strong>
                                                {formatDate(
                                                    detailAppeal.submittedAt
                                                )}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Appeal Window</span>
                                            <strong>
                                                {appealWindow.isOpen
                                                    ? 'Open'
                                                    : appealWindow.hasClosed
                                                      ? 'Closed'
                                                      : '—'}
                                                {' · deadline '}
                                                {formatDate(
                                                    appealWindow.endsAt ||
                                                        detailAppeal.appealWindowEndsAt
                                                )}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>First Published</span>
                                            <strong>
                                                {formatDate(
                                                    appealWindow.firstPublishedAt ||
                                                        detailAppeal.firstPublishedAt
                                                )}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Disputed Average</span>
                                            <strong>
                                                {formatScore(
                                                    detailAppeal.disputedAverage
                                                )}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Current Rank</span>
                                            <strong>
                                                {detailAppeal.currentRank ??
                                                    currentResult?.rank ??
                                                    '—'}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>
                                                Challenged / Current Version
                                            </span>
                                            <strong>
                                                {detailAppeal.challengedResultVersion ??
                                                    '—'}
                                                {' / '}
                                                {expectedResultVersion ?? '—'}
                                            </strong>
                                        </div>
                                    </div>

                                    {detailAppeal.challengedResultVersion !==
                                        null &&
                                        detailAppeal.challengedResultVersion !==
                                            undefined &&
                                        expectedResultVersion !== null &&
                                        detailAppeal.challengedResultVersion !==
                                            expectedResultVersion && (
                                            <p className="appeals-note">
                                                The published ranking has
                                                changed since this appeal
                                                was submitted (challenged
                                                version{' '}
                                                {
                                                    detailAppeal.challengedResultVersion
                                                }
                                                , current version{' '}
                                                {expectedResultVersion}).
                                                Rule against the current
                                                version shown above.
                                            </p>
                                        )}

                                    {currentResult &&
                                        (currentResult.totalScore !==
                                            undefined ||
                                            currentResult.criterionAverages) && (
                                            <p className="appeals-note">
                                                Current result
                                                {currentResult.version
                                                    ? ` (version ${currentResult.version})`
                                                    : ''}
                                                {currentResult.rank !==
                                                    null &&
                                                currentResult.rank !==
                                                    undefined
                                                    ? ` · Rank ${currentResult.rank}`
                                                    : ''}
                                                {currentResult.criterionAverages
                                                    ? ` · Design ${formatScore(currentResult.criterionAverages.design)}` +
                                                      ` · Execution ${formatScore(currentResult.criterionAverages.execution)}` +
                                                      ` · Impact ${formatScore(currentResult.criterionAverages.impact)}`
                                                    : ''}
                                                {currentResult.totalScore !==
                                                    null &&
                                                currentResult.totalScore !==
                                                    undefined
                                                    ? ` · Total ${formatScore(currentResult.totalScore)}`
                                                    : ''}
                                            </p>
                                        )}

                                    <h3>Grounds</h3>
                                    <p className="appeals-grounds">
                                        {detailAppeal.grounds || '—'}
                                    </p>

                                    {isPendingAppeal(detailAppeal) ? (
                                        <RulingForm
                                            key={`${detailAppeal.id}-${expectedResultVersion}`}
                                            appeal={detailAppeal}
                                            expectedResultVersion={
                                                expectedResultVersion
                                            }
                                            submitting={submitting}
                                            onRule={handleRule}
                                        />
                                    ) : ruling ? (
                                        <div className="appeals-ruling">
                                            <h3>Ruling</h3>
                                            <p>
                                                Decision:{' '}
                                                <strong>
                                                    {ruling.decision}
                                                </strong>
                                                {ruling.ruledAt
                                                    ? ` · Ruled ${formatDate(ruling.ruledAt)}`
                                                    : ''}
                                            </p>
                                            {ruling.reasons && (
                                                <p className="appeals-grounds">
                                                    {ruling.reasons}
                                                </p>
                                            )}
                                            {ruling.certifiedScore !==
                                                null &&
                                                ruling.certifiedScore !==
                                                    undefined && (
                                                    <p>
                                                        Certified{' '}
                                                        {criterionLabel(
                                                            detailAppeal.criterion
                                                        )}{' '}
                                                        score:{' '}
                                                        <strong>
                                                            {formatScore(
                                                                ruling.certifiedScore
                                                            )}
                                                        </strong>
                                                    </p>
                                                )}
                                            <p>
                                                Reviewed version{' '}
                                                {ruling.reviewedResultVersion ??
                                                    '—'}
                                                {ruling.publishedResultVersion
                                                    ? ` · Published as version ${ruling.publishedResultVersion}`
                                                    : ''}
                                            </p>
                                            {detailAppeal.eventId &&
                                                rulingVersion && (
                                                    <Link
                                                        to={`/results?eventId=${detailAppeal.eventId}&version=${rulingVersion}`}
                                                    >
                                                        View Public Results
                                                        (version{' '}
                                                        {rulingVersion})
                                                    </Link>
                                                )}
                                        </div>
                                    ) : (
                                        <p className="appeals-note">
                                            This appeal has already been
                                            decided ({detailAppeal.status}).
                                        </p>
                                    )}
                                </>
                            ) : null}
                        </section>
                    )}

                    <p className="appeals-count">
                        {loading
                            ? 'Loading appeals…'
                            : `${count ?? appeals.length} appeal${
                                  (count ?? appeals.length) === 1 ? '' : 's'
                              }`}
                    </p>

                    {!loading && appeals.length === 0 ? (
                        <p>No appeals found.</p>
                    ) : (
                        appeals.map((appeal) => (
                            <section
                                key={appeal.id}
                                className={`appeals-card${
                                    appeal.id === selectedId
                                        ? ' appeals-card-selected'
                                        : ''
                                }`}
                            >
                                <div className="appeals-card-header">
                                    <div>
                                        <h2>
                                            {appeal.eventTitle || 'Competition'}{' '}
                                            ({appeal.eventCode || '—'})
                                        </h2>
                                        <p>
                                            {appeal.teamName || 'Team'}
                                            {' · '}
                                            {criterionLabel(appeal.criterion)}
                                            {' · '}Disputed average{' '}
                                            {formatScore(
                                                appeal.disputedAverage
                                            )}
                                            {appeal.currentRank !== null &&
                                            appeal.currentRank !== undefined
                                                ? ` · Current rank ${appeal.currentRank}`
                                                : ''}
                                        </p>
                                        <p>
                                            Captain:{' '}
                                            {appeal.appellant?.name || '—'}
                                            {appeal.appellant?.email
                                                ? ` (${appeal.appellant.email})`
                                                : ''}
                                            {' · '}Submitted{' '}
                                            {formatDate(appeal.submittedAt)}
                                        </p>
                                        <p>
                                            Challenged version{' '}
                                            {appeal.challengedResultVersion ??
                                                '—'}
                                            {' · '}Current version{' '}
                                            {appeal.currentResultVersion ??
                                                '—'}
                                            {' · '}Window deadline{' '}
                                            {formatDate(
                                                appeal.appealWindowEndsAt
                                            )}
                                        </p>
                                    </div>
                                    <div className="appeals-card-side">
                                        <span
                                            className={`appeals-status ${normalize(appeal.status)}`}
                                        >
                                            {appeal.status || 'Pending'}
                                        </span>
                                        <button
                                            type="button"
                                            className="appeals-view-button"
                                            onClick={() =>
                                                selectAppeal(appeal.id)
                                            }
                                        >
                                            {isPendingAppeal(appeal)
                                                ? 'Review Appeal'
                                                : 'View Appeal'}
                                        </button>
                                    </div>
                                </div>
                            </section>
                        ))
                    )}
                </section>
            </main>
            <Footer />
        </>
    );
}

export default Appeals;
