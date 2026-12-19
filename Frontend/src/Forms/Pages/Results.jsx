import { useEffect, useState } from 'react';
import {
    Link,
    useNavigate,
    useParams,
    useSearchParams
} from 'react-router-dom';
import axios from 'axios';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';
import { API_BASE_URL } from '../../Services/apiConfig';

import './Results.css';

const competitionIdOf = (competition) =>
    competition?.id || competition?._id || competition?.eventId || '';

const competitionCodeOf = (competition) =>
    competition?.code || competition?.eventCode || '';

const competitionTitleOf = (competition) =>
    competition?.title || competition?.eventTitle || '';

const venueLabel = (venue) => {
    if (!venue) return 'Not available';
    if (typeof venue === 'string') return venue;

    return venue.code
        ? `${venue.name || 'Venue'} (${venue.code})`
        : venue.name || 'Not available';
};

const formatDateTime = (value) => {
    if (!value) return 'Not available';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return 'Not available';

    return `${date.toLocaleString('en-PK', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Karachi'
    })} PKT`;
};

// Handles both "HH:MM" PKT strings and full datetimes, as on EventDetails.
const formatSessionTime = (value) => {
    if (!value) return 'Not available';

    const clockMatch = /^(\d{1,2}):(\d{2})/.exec(String(value));

    if (clockMatch && !String(value).includes('T')) {
        const hour = Number(clockMatch[1]) % 24;
        const period = hour >= 12 ? 'PM' : 'AM';

        return `${hour % 12 || 12}:${clockMatch[2]} ${period} PKT`;
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return 'Not available';

    return `${date.toLocaleTimeString('en-PK', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Asia/Karachi'
    })} PKT`;
};

// Scores arrive as two-decimal strings; show them exactly as published.
const formatScore = (value) => {
    if (value === null || value === undefined || value === '') {
        return '—';
    }

    return typeof value === 'number' ? value.toFixed(2) : String(value);
};

// A published version may carry its source (for example an appeal
// ruling); keep it so appeal versions can be labelled as such.
const versionSourceOf = (item) =>
    item && typeof item === 'object'
        ? item.source || item.publicationSource || item.origin || ''
        : '';

const isAppealSource = (source) =>
    /appeal/i.test(String(source || ''));

const versionOptionsOf = (source) => {
    const versions = source?.availableVersions;

    if (!Array.isArray(versions)) return [];

    return versions
        .map((item) => ({
            version:
                item && typeof item === 'object' ? item.version : item,
            source: versionSourceOf(item)
        }))
        .filter(
            (item) =>
                item.version !== null &&
                item.version !== undefined &&
                item.version !== ''
        )
        .map((item) => ({ ...item, version: Number(item.version) }))
        .filter((item) => Number.isFinite(item.version))
        .sort((a, b) => a.version - b.version);
};

function Results() {
    const { id: routeEventId } = useParams();
    const [searchParams, setSearchParams] = useSearchParams();
    const navigate = useNavigate();

    const [competitions, setCompetitions] = useState([]);
    const [competitionsLoading, setCompetitionsLoading] = useState(true);
    const [competitionsError, setCompetitionsError] = useState('');

    const [selectedId, setSelectedId] = useState(
        routeEventId || searchParams.get('eventId') || ''
    );
    const [version, setVersion] = useState(() => {
        const requested = searchParams.get('version');
        return requested && /^\d+$/.test(requested) ? requested : '';
    });

    const [detail, setDetail] = useState(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState('');
    const [unpublished, setUnpublished] = useState(false);

    // Competitions with published results, for the selector.
    useEffect(() => {
        let ignore = false;

        const fetchCompetitions = async () => {
            try {
                setCompetitionsLoading(true);
                setCompetitionsError('');

                const response = await axios.get(
                    `${API_BASE_URL}/events/results/competitions`
                );

                if (ignore) return;

                if (response.data.success) {
                    setCompetitions(response.data.competitions || []);
                } else {
                    setCompetitionsError(
                        response.data.message ||
                            'Failed to load published results.'
                    );
                }
            } catch (fetchError) {
                if (!ignore) {
                    setCompetitionsError(
                        fetchError.response?.data?.message ||
                            'Unable to load published results. Please try again.'
                    );
                }
            } finally {
                if (!ignore) setCompetitionsLoading(false);
            }
        };

        fetchCompetitions();

        return () => {
            ignore = true;
        };
    }, []);

    // Without a deep link or explicit choice, open on the first
    // published competition (derived, so no extra render pass).
    const firstPublished =
        competitions.find(
            (competition) =>
                competition.currentVersion !== null &&
                competition.currentVersion !== undefined
        ) || competitions[0];
    const effectiveSelectedId =
        selectedId || competitionIdOf(firstPublished);

    // Published rankings for the selected competition / version.
    useEffect(() => {
        if (!effectiveSelectedId) return undefined;

        let ignore = false;

        const fetchResult = async () => {
            try {
                setDetailLoading(true);
                setDetailError('');
                setUnpublished(false);

                const response = await axios.get(
                    `${API_BASE_URL}/events/${effectiveSelectedId}/results`,
                    version ? { params: { version } } : {}
                );

                if (ignore) return;

                if (response.data.success) {
                    setDetail({
                        competition: response.data.competition || null,
                        result: response.data.result || null
                    });
                } else {
                    setDetail(null);
                    setDetailError(
                        response.data.message ||
                            'Failed to load these results.'
                    );
                }
            } catch (fetchError) {
                if (ignore) return;

                setDetail(null);

                if (fetchError.response?.status === 404) {
                    // Unpublished competition (or unknown version):
                    // a graceful empty state, not a failure.
                    setUnpublished(true);
                } else {
                    setDetailError(
                        fetchError.response?.data?.message ||
                            'Unable to load these results. Please try again.'
                    );
                }
            } finally {
                if (!ignore) setDetailLoading(false);
            }
        };

        fetchResult();

        return () => {
            ignore = true;
        };
    }, [effectiveSelectedId, version]);

    const handleCompetitionChange = (event) => {
        const nextId = event.target.value;

        setSelectedId(nextId);
        setVersion('');

        if (routeEventId && nextId !== routeEventId) {
            navigate(
                nextId
                    ? `/results?eventId=${encodeURIComponent(nextId)}`
                    : '/results'
            );
        } else {
            setSearchParams(
                nextId && !routeEventId ? { eventId: nextId } : {},
                { replace: true }
            );
        }
    };

    const handleVersionChange = (event) => {
        const nextVersion = event.target.value;

        setVersion(nextVersion);

        const params = {};
        if (!routeEventId && effectiveSelectedId) {
            params.eventId = effectiveSelectedId;
        }
        if (nextVersion) params.version = nextVersion;
        setSearchParams(params, { replace: true });
    };

    const selectedEntry = competitions.find(
        (competition) => competitionIdOf(competition) === effectiveSelectedId
    );
    const competition =
        detail?.competition ||
        selectedEntry ||
        (detail?.result
            ? {
                  code: detail.result.eventCode,
                  title: detail.result.eventTitle
              }
            : null);
    const result = detail?.result || null;
    const rankings = result?.rankings || [];
    const excludedTeams = result?.excludedTeams || [];

    const availableVersions = versionOptionsOf(result).length > 0
        ? versionOptionsOf(result)
        : versionOptionsOf(selectedEntry);
    const shownVersionIsAppeal = isAppealSource(
        result?.source || result?.publicationSource || result?.origin
    );
    const currentVersion =
        result?.currentVersion ??
        selectedEntry?.currentVersion ??
        result?.version ??
        null;
    const shownVersion = result?.version ?? (version ? Number(version) : null);
    const versionSelectValue =
        version || (shownVersion !== null ? String(shownVersion) : '');

    const hasPublishedCompetitions = competitions.some(
        (item) =>
            item.currentVersion !== null &&
            item.currentVersion !== undefined
    );

    return (
        <>
            <Navbar />

            <main className="results-page">
                <section className="results-heading">
                    <span>COMPETITION RESULTS</span>
                    <h1>Published Results</h1>
                    <p>
                        Final rankings for festival competitions, with
                        Design, Execution and Impact averages and total
                        scores exactly as published.
                    </p>
                </section>

                <section className="results-content">
                    <div className="results-toolbar">
                        <div className="results-field">
                            <label htmlFor="results-competition">
                                Competition
                            </label>
                            <select
                                id="results-competition"
                                value={effectiveSelectedId}
                                onChange={handleCompetitionChange}
                                disabled={competitionsLoading}
                            >
                                <option value="">
                                    {competitionsLoading
                                        ? 'Loading competitions...'
                                        : 'Select a competition'}
                                </option>
                                {effectiveSelectedId && !selectedEntry && (
                                    <option value={effectiveSelectedId}>
                                        Selected competition
                                    </option>
                                )}
                                {competitions.map((item) => (
                                    <option
                                        key={competitionIdOf(item)}
                                        value={competitionIdOf(item)}
                                    >
                                        {competitionCodeOf(item)
                                            ? `${competitionCodeOf(item)} — `
                                            : ''}
                                        {competitionTitleOf(item) ||
                                            'Competition'}
                                        {item.festivalDay
                                            ? ` (Day ${item.festivalDay})`
                                            : ''}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="results-field">
                            <label htmlFor="results-version">
                                Published Version
                            </label>
                            <select
                                id="results-version"
                                value={versionSelectValue}
                                onChange={handleVersionChange}
                                disabled={
                                    !result || availableVersions.length === 0
                                }
                            >
                                {availableVersions.length === 0 ? (
                                    <option value="">
                                        No published version
                                    </option>
                                ) : (
                                    availableVersions.map((item) => (
                                        <option
                                            key={item.version}
                                            value={item.version}
                                        >
                                            Version {item.version}
                                            {item.version === currentVersion
                                                ? ' (current)'
                                                : ''}
                                            {isAppealSource(item.source)
                                                ? ' · Appeal'
                                                : ''}
                                        </option>
                                    ))
                                )}
                            </select>
                        </div>
                    </div>

                    {competitionsError && (
                        <div className="results-empty" role="alert">
                            <h2>Unable to Load Results</h2>
                            <p>{competitionsError}</p>
                        </div>
                    )}

                    {!competitionsLoading &&
                        !competitionsError &&
                        !effectiveSelectedId && (
                            <div className="results-empty">
                                <h2>No Results Published Yet</h2>
                                <p>
                                    {hasPublishedCompetitions
                                        ? 'Select a competition above to see its published rankings.'
                                        : 'No competition results have been published yet. Rankings will appear here once an organizer publishes them.'}
                                </p>
                                <Link
                                    to="/events"
                                    className="results-link-button"
                                >
                                    Browse Events
                                </Link>
                            </div>
                        )}

                    {effectiveSelectedId && detailLoading && (
                        <div className="results-empty" role="status">
                            <h2>Loading Results...</h2>
                            <p>Please wait while we retrieve the rankings.</p>
                        </div>
                    )}

                    {effectiveSelectedId && !detailLoading && unpublished && (
                        <div className="results-empty">
                            <h2>Results Not Published Yet</h2>
                            <p>
                                {version
                                    ? `Version ${version} is not available for this competition. It may not have been published yet, or that version does not exist.`
                                    : 'Results for this competition have not been published yet. They will appear here once judging is complete and an organizer publishes them.'}
                            </p>
                            {version && (
                                <button
                                    type="button"
                                    className="results-link-button"
                                    onClick={() =>
                                        handleVersionChange({
                                            target: { value: '' }
                                        })
                                    }
                                >
                                    View Current Version
                                </button>
                            )}
                            <Link
                                to={`/events/${effectiveSelectedId}`}
                                className="results-link-button secondary"
                            >
                                View Event Details
                            </Link>
                        </div>
                    )}

                    {effectiveSelectedId && !detailLoading && detailError && (
                        <div className="results-empty" role="alert">
                            <h2>Unable to Load These Results</h2>
                            <p>{detailError}</p>
                        </div>
                    )}

                    {effectiveSelectedId && !detailLoading && result && (
                        <>
                            <section
                                className="results-summary"
                                aria-label="Competition and publication details"
                            >
                                <div>
                                    <span className="results-code">
                                        {competitionCodeOf(competition) ||
                                            'Competition'}
                                        {competition?.festivalDay
                                            ? ` · Day ${competition.festivalDay}`
                                            : ''}
                                    </span>
                                    <h2>
                                        {competitionTitleOf(competition) ||
                                            'Competition Results'}
                                    </h2>
                                    <p>
                                        {[
                                            competition?.venue
                                                ? venueLabel(
                                                      competition.venue
                                                  )
                                                : null,
                                            competition?.sessionStart
                                                ? `${formatSessionTime(competition.sessionStart)} – ${formatSessionTime(competition.sessionEnd)}`
                                                : null,
                                            `${rankings.length} ranked team${rankings.length === 1 ? '' : 's'}`,
                                            `${excludedTeams.length} excluded team${excludedTeams.length === 1 ? '' : 's'}`
                                        ]
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </p>
                                </div>

                                <dl className="results-publication">
                                    <div>
                                        <dt>Version Shown</dt>
                                        <dd>
                                            {shownVersion ?? 'Not available'}
                                            {currentVersion !== null &&
                                                shownVersion !== null &&
                                                shownVersion !== currentVersion
                                                ? ` (current: ${currentVersion})`
                                                : ''}
                                        </dd>
                                    </div>
                                    {shownVersionIsAppeal && (
                                        <div>
                                            <dt>Source</dt>
                                            <dd>
                                                Appeal ruling
                                                {shownVersion !== null
                                                    ? ` — version ${shownVersion}`
                                                    : ''}
                                            </dd>
                                        </div>
                                    )}
                                    <div>
                                        <dt>Published</dt>
                                        <dd>
                                            {formatDateTime(
                                                result.publishedAt
                                            )}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt>First Published</dt>
                                        <dd>
                                            {formatDateTime(
                                                result.firstPublishedAt ??
                                                    selectedEntry?.firstPublishedAt
                                            )}
                                        </dd>
                                    </div>
                                </dl>
                            </section>

                            <section
                                className="results-section"
                                aria-labelledby="results-rankings-heading"
                            >
                                <h2 id="results-rankings-heading">
                                    Rankings
                                </h2>

                                {rankings.length === 0 ? (
                                    <p className="results-note">
                                        No eligible teams were ranked in
                                        this version.
                                    </p>
                                ) : (
                                    <div className="results-table-wrap">
                                        <table className="results-table">
                                            <caption>
                                                Published rankings for{' '}
                                                {competitionTitleOf(
                                                    competition
                                                ) || 'this competition'}
                                                {shownVersion !== null
                                                    ? `, version ${shownVersion}`
                                                    : ''}
                                            </caption>
                                            <thead>
                                                <tr>
                                                    <th scope="col">Rank</th>
                                                    <th scope="col">Team</th>
                                                    <th scope="col">
                                                        Design Average
                                                    </th>
                                                    <th scope="col">
                                                        Execution Average
                                                    </th>
                                                    <th scope="col">
                                                        Impact Average
                                                    </th>
                                                    <th scope="col">
                                                        Total Score
                                                    </th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {rankings.map((row) => (
                                                    <tr
                                                        key={
                                                            row.registrationId ||
                                                            `${row.rank}-${row.teamName}`
                                                        }
                                                    >
                                                        <th scope="row">
                                                            {row.rank}
                                                        </th>
                                                        <td>
                                                            {row.teamName ||
                                                                'Team'}
                                                        </td>
                                                        <td>
                                                            {formatScore(
                                                                row
                                                                    .criterionAverages
                                                                    ?.design
                                                            )}
                                                        </td>
                                                        <td>
                                                            {formatScore(
                                                                row
                                                                    .criterionAverages
                                                                    ?.execution
                                                            )}
                                                        </td>
                                                        <td>
                                                            {formatScore(
                                                                row
                                                                    .criterionAverages
                                                                    ?.impact
                                                            )}
                                                        </td>
                                                        <td>
                                                            <strong>
                                                                {formatScore(
                                                                    row.totalScore
                                                                )}
                                                            </strong>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </section>

                            <section
                                className="results-section"
                                aria-labelledby="results-excluded-heading"
                            >
                                <h2 id="results-excluded-heading">
                                    Excluded Teams
                                </h2>

                                {excludedTeams.length === 0 ? (
                                    <p className="results-note">
                                        No teams were excluded from these
                                        results.
                                    </p>
                                ) : (
                                    <div className="results-table-wrap">
                                        <table className="results-table">
                                            <caption>
                                                Teams excluded from the
                                                published rankings, with the
                                                reason for each exclusion
                                            </caption>
                                            <thead>
                                                <tr>
                                                    <th scope="col">Team</th>
                                                    <th scope="col">Reason</th>
                                                    <th scope="col">
                                                        Present
                                                    </th>
                                                    <th scope="col">
                                                        Captain Present
                                                    </th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {excludedTeams.map((row) => (
                                                    <tr
                                                        key={
                                                            row.registrationId ||
                                                            row.teamName
                                                        }
                                                    >
                                                        <th scope="row">
                                                            {row.teamName ||
                                                                'Team'}
                                                        </th>
                                                        <td>
                                                            {row.exclusionReason ||
                                                                'Excluded'}
                                                        </td>
                                                        <td>
                                                            {row.presentCount ??
                                                                '—'}
                                                            {row.requiredPresentCount !==
                                                                undefined &&
                                                            row.requiredPresentCount !==
                                                                null
                                                                ? ` of ${row.requiredPresentCount} required`
                                                                : ''}
                                                            {row.submittedRosterSize !==
                                                                undefined &&
                                                            row.submittedRosterSize !==
                                                                null
                                                                ? ` (roster ${row.submittedRosterSize})`
                                                                : ''}
                                                        </td>
                                                        <td>
                                                            {row.captainPresent ===
                                                            undefined ||
                                                            row.captainPresent ===
                                                                null
                                                                ? '—'
                                                                : row.captainPresent
                                                                  ? 'Yes'
                                                                  : 'No'}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </section>
                        </>
                    )}
                </section>
            </main>

            <Footer />
        </>
    );
}

export default Results;
