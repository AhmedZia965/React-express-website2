import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import {
    getEvaluationHistory,
    getJudgeCompetition,
    saveEvaluationDraft,
    submitEvaluation
} from '../../Services/JudgeApi/judgeService';
import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';
import './JudgeDashboard.css';
import './JudgeCompetition.css';

const scoreField = z.coerce
    .number()
    .int('Scores must be whole numbers.')
    .min(0, 'Scores cannot be below 0.')
    .max(100, 'Scores cannot exceed 100.');

// Same Zod + react-hook-form pattern as the existing validated forms.
const evaluationSchema = z.object({
    design: scoreField,
    execution: scoreField,
    impact: scoreField
});

const draftSchema = z.object({
    design: scoreField.optional(),
    execution: scoreField.optional(),
    impact: scoreField.optional()
});

const formatDateTime = (value) =>
    value
        ? new Date(value).toLocaleString('en-PK', {
              timeZone: 'Asia/Karachi',
              dateStyle: 'medium',
              timeStyle: 'short'
          })
        : 'Not available';

const formatTime = (value) =>
    value
        ? new Date(value).toLocaleTimeString('en-PK', {
              timeZone: 'Asia/Karachi',
              hour: '2-digit',
              minute: '2-digit',
              hour12: false
          })
        : '';

function TeamEvaluationForm({
    eventId,
    team,
    canEvaluate,
    resultsLocked,
    onChanged
}) {
    const evaluation = team.evaluation || {};
    const initial = evaluation.draftScores || evaluation.submittedScores || {};
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [history, setHistory] = useState(null);
    const [busy, setBusy] = useState(false);

    const {
        register,
        handleSubmit,
        getValues,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(evaluationSchema),
        defaultValues: {
            design: initial.design ?? '',
            execution: initial.execution ?? '',
            impact: initial.impact ?? ''
        }
    });

    const loadHistory = async () => {
        try {
            const response = await getEvaluationHistory(
                eventId,
                team.registrationId
            );
            setHistory(response.history || []);
        } catch (historyError) {
            setError(
                historyError.response?.data?.message ||
                    'Failed to load evaluation history.'
            );
        }
    };

    const handleDraft = async () => {
        setMessage('');
        setError('');
        const raw = getValues();
        const entered = Object.fromEntries(
            Object.entries(raw).filter(
                ([, value]) => value !== '' && value !== null
            )
        );
        const parsed = draftSchema.safeParse(entered);
        if (!parsed.success || Object.keys(parsed.data).length === 0) {
            setError(
                parsed.success
                    ? 'Enter at least one score to save a draft.'
                    : parsed.error.issues[0].message
            );
            return;
        }
        setBusy(true);
        try {
            await saveEvaluationDraft(eventId, team.registrationId, {
                scores: parsed.data,
                // Required by the server on draft and submit alike:
                // always send the loaded evaluation's version (0 before
                // the first draft/submission; refreshed on reload/409).
                expectedEvaluationVersion: evaluation.evaluationVersion ?? 0
            });
            setMessage('Private draft saved. It does not replace any submitted score.');
            await onChanged();
        } catch (draftError) {
            setError(
                draftError.response?.data?.message ||
                    'Failed to save draft.'
            );
            if (draftError.response?.status === 409) await onChanged();
        } finally {
            setBusy(false);
        }
    };

    const onSubmit = async (data) => {
        setMessage('');
        setError('');
        setBusy(true);
        try {
            const response = await submitEvaluation(
                eventId,
                team.registrationId,
                {
                    scores: data,
                    expectedEvaluationVersion:
                        evaluation.evaluationVersion ?? 0
                }
            );
            setMessage(
                response.idempotentReplay
                    ? 'Those scores were already recorded.'
                    : evaluation.submittedScores
                      ? 'Revised scores submitted. The previous version is preserved.'
                      : 'Scores submitted.'
            );
            await onChanged();
            await loadHistory();
        } catch (submitError) {
            setError(
                submitError.response?.data?.message ||
                    'Failed to submit scores.'
            );
            if (submitError.response?.status === 409) await onChanged();
        } finally {
            setBusy(false);
        }
    };

    const locked = !canEvaluate || evaluation.isLocked || resultsLocked;
    const lockedByPublication = Boolean(
        evaluation.isLocked || resultsLocked
    );

    return (
        <article className="judge-team-card">
            <div className="judge-team-heading">
                <div>
                    <h3>{team.teamName || 'Team'}</h3>
                    <p>
                        Captain: {team.captain?.name || 'Not available'} ·
                        Roster {team.rosterSize} · Present {team.presentCount}
                        /{team.requiredPresentCount} required
                    </p>
                </div>
                <span className="judge-status-badge">
                    {evaluation.status || 'NotStarted'}
                    {evaluation.version
                        ? ` · version ${evaluation.version}`
                        : ''}
                </span>
            </div>

            {evaluation.submittedScores && (
                <p className="judge-submitted-summary">
                    Submitted {formatDateTime(evaluation.submittedAt)} —
                    Design {evaluation.submittedScores.design}, Execution{' '}
                    {evaluation.submittedScores.execution}, Impact{' '}
                    {evaluation.submittedScores.impact}.{' '}
                    {lockedByPublication
                        ? 'Evaluations are locked now that results are published.'
                        : 'You may revise until results are published.'}
                </p>
            )}
            {lockedByPublication && (
                <p className="judge-locked-note" role="status">
                    🔒 Evaluations locked — results have been published,
                    so drafts, submissions and revisions are disabled.
                </p>
            )}
            {evaluation.draftScores && (
                <p className="judge-draft-summary">
                    Private draft saved{' '}
                    {formatDateTime(evaluation.draftUpdatedAt)}. Drafts are
                    visible only to you.
                </p>
            )}

            <form
                className="judge-score-form"
                onSubmit={handleSubmit(onSubmit)}
            >
                {[
                    ['design', 'Design'],
                    ['execution', 'Execution'],
                    ['impact', 'Impact']
                ].map(([field, label]) => (
                    <label key={field}>
                        {label} (0–100)
                        <input
                            type="number"
                            min="0"
                            max="100"
                            step="1"
                            disabled={locked || busy}
                            {...register(field)}
                        />
                        {errors[field] && (
                            <span className="form-error">
                                {errors[field].message}
                            </span>
                        )}
                    </label>
                ))}
                <div className="judge-score-actions">
                    <button
                        type="button"
                        disabled={locked || busy}
                        onClick={handleDraft}
                    >
                        Save private draft
                    </button>
                    <button type="submit" disabled={locked || busy}>
                        {evaluation.submittedScores
                            ? 'Submit revision'
                            : 'Submit scores'}
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={loadHistory}
                    >
                        My version history
                    </button>
                </div>
            </form>

            {message && <p className="judge-form-message">{message}</p>}
            {error && <p className="form-error">{error}</p>}

            {history && (
                <div className="judge-history">
                    <h4>My submitted versions</h4>
                    {history.length === 0 ? (
                        <p>No submitted versions yet.</p>
                    ) : (
                        <ul>
                            {history.map((version) => (
                                <li key={version.version}>
                                    Version {version.version} — Design{' '}
                                    {version.scores.design}, Execution{' '}
                                    {version.scores.execution}, Impact{' '}
                                    {version.scores.impact} ·{' '}
                                    {formatDateTime(version.submittedAt)}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </article>
    );
}

function JudgeCompetition() {
    const { eventId } = useParams();
    const [competition, setCompetition] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const load = useCallback(async () => {
        try {
            const response = await getJudgeCompetition(eventId);
            setCompetition(response.competition);
            setError('');
        } catch (loadError) {
            setError(
                loadError.response?.data?.message ||
                    'Failed to load this competition.'
            );
        } finally {
            setLoading(false);
        }
    }, [eventId]);

    useEffect(() => {
        load();
    }, [load]);

    const resultsLocked = Boolean(
        competition?.evaluationsLocked || competition?.resultsPublished
    );
    const resultsVersion = competition?.resultsVersion;

    return (
        <>
            <Navbar />
            <main className="judge-dashboard">
                <Link className="judge-back-link" to="/judge">
                    ← My assigned competitions
                </Link>

                {loading && <p>Loading competition…</p>}
                {error && <p className="form-error">{error}</p>}

                {!loading && competition && (
                    <>
                        <section className="judge-welcome">
                            <div>
                                <span className="judge-label">
                                    {competition.code} · DAY{' '}
                                    {competition.festivalDay}
                                </span>
                                <h1>{competition.title}</h1>
                                <p>
                                    {competition.venue?.code} —{' '}
                                    {competition.venue?.name} ·{' '}
                                    {formatTime(competition.sessionStart)}–
                                    {formatTime(competition.sessionEnd)} PKT
                                </p>
                                <p>
                                    Your progress:{' '}
                                    {competition.progress.submittedCount} of{' '}
                                    {competition.progress.eligibleTeamCount}{' '}
                                    eligible teams submitted (
                                    {competition.progress.percentComplete}%).
                                </p>
                                {!competition.canEvaluate &&
                                    !resultsLocked && (
                                        <p>
                                            {competition.canEvaluateReason}
                                        </p>
                                    )}
                                {resultsLocked && (
                                    <div
                                        className="judge-results-locked"
                                        role="status"
                                    >
                                        <p>
                                            🔒 Results published
                                            {resultsVersion
                                                ? ` (version ${resultsVersion})`
                                                : ''}{' '}
                                            — evaluations are locked.
                                            Drafts, submissions and
                                            revisions are disabled; your
                                            submitted scores and version
                                            history remain visible to you.
                                        </p>
                                        <Link
                                            to={`/results?eventId=${eventId}${
                                                resultsVersion
                                                    ? `&version=${resultsVersion}`
                                                    : ''
                                            }`}
                                        >
                                            View Public Results
                                        </Link>
                                    </div>
                                )}
                            </div>
                            <div className="judge-welcome-icon">⚖️</div>
                        </section>

                        <section className="judge-information">
                            <div className="judge-section-heading">
                                <h2>Eligible teams</h2>
                                <p>
                                    Scores are whole numbers from 0 to 100.{' '}
                                    {resultsLocked
                                        ? 'Results are published and evaluations are locked; your individual scores stay private to you.'
                                        : 'Drafts and unpublished submissions are private to you.'}
                                </p>
                            </div>
                            {competition.eligibleTeams.length === 0 ? (
                                <div className="judge-notice">
                                    <span>ℹ️</span>
                                    <p>
                                        {competition.attendanceFinalized
                                            ? 'No teams qualified for scoring in this competition.'
                                            : 'Eligible teams will appear once attendance is final.'}
                                    </p>
                                </div>
                            ) : (
                                competition.eligibleTeams.map((team) => (
                                    <TeamEvaluationForm
                                        key={`${team.registrationId}-${team.evaluation?.evaluationVersion || 0}`}
                                        eventId={eventId}
                                        team={team}
                                        canEvaluate={
                                            competition.canEvaluate &&
                                            !resultsLocked
                                        }
                                        resultsLocked={resultsLocked}
                                        onChanged={load}
                                    />
                                ))
                            )}
                        </section>

                        {competition.excludedTeams.length > 0 && (
                            <section className="judge-information">
                                <div className="judge-section-heading">
                                    <h2>Excluded teams</h2>
                                    <p>
                                        These teams did not qualify and cannot
                                        be scored.
                                    </p>
                                </div>
                                {competition.excludedTeams.map((team) => (
                                    <article
                                        className="judge-team-card"
                                        key={team.registrationId}
                                    >
                                        <h3>{team.teamName || 'Team'}</h3>
                                        <p>{team.exclusionReason}</p>
                                    </article>
                                ))}
                            </section>
                        )}
                    </>
                )}
            </main>
            <Footer />
        </>
    );
}

export default JudgeCompetition;
