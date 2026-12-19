
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../Context/AuthContext';
import {
    getAssignedCompetitions,
    getJudgeProfile
} from '../../Services/JudgeApi/judgeService';
import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';
import './JudgeDashboard.css';
import './JudgeCompetition.css';

function JudgeDashboard() {
    const { user, updateUser, logout } = useAuth();
    const navigate = useNavigate();

    const [judge, setJudge] = useState(user);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');
    const [competitions, setCompetitions] = useState([]);
    const [competitionsError, setCompetitionsError] = useState('');

    const handleLogout = () => {
        localStorage.removeItem('token');
        logout();
        navigate('/login', { replace: true });
    };

    useEffect(() => {
        const fetchJudgeProfile = async () => {
            try {
                const response = await getJudgeProfile();

                if (response.success) {
                    setJudge(response.user || response.judge);

                    updateUser(response.user || response.judge);
                }

                try {
                    const competitionsResponse =
                        await getAssignedCompetitions();
                    setCompetitions(
                        competitionsResponse.competitions || []
                    );
                } catch (competitionsLoadError) {
                    setCompetitionsError(
                        competitionsLoadError.response?.data?.message ||
                            'Failed to load assigned competitions.'
                    );
                }
            } catch (error) {
                setError(
                    error.response?.data?.message ||
                    'Failed to load judge information.'
                );
            } finally {
                setIsLoading(false);
            }
        };

        fetchJudgeProfile();
    }, []);

    return (
        <>
            <Navbar />

            <main className="judge-dashboard">

                <section className="judge-welcome">
                    <div>
                        <span className="judge-label">
                            JUDGE PORTAL
                        </span>

                        <h1>
                            Welcome, {judge?.name || 'Judge'}!
                        </h1>

                        <p>
                            Welcome to the University Technology Festival.
                            Your assigned competitions and account information
                            are displayed below.
                        </p>

                        <button
                            type="button"
                            className="judge-logout-button"
                            onClick={handleLogout}
                        >
                            Sign Out
                        </button>
                    </div>

                    <div className="judge-welcome-icon">
                        ⚖️
                    </div>
                </section>

                <section className="judge-information">

                    <div className="judge-section-heading">
                        <h2>My Account Information</h2>

                        <p>
                            View your registered identity information.
                        </p>
                    </div>

                    {isLoading && (
                        <p>Loading judge information...</p>
                    )}

                    {error && (
                        <p>{error}</p>
                    )}

                    {!isLoading && !error && (
                        <div className="judge-information-card">

                            <div className="judge-profile-icon">
                                👤
                            </div>

                            <div className="judge-detail">
                                <span>Full Name</span>
                                <strong>
                                    {judge?.name || 'Not available'}
                                </strong>
                            </div>

                            <div className="judge-detail">
                                <span>Email Address</span>
                                <strong>
                                    {judge?.email || 'Not available'}
                                </strong>
                            </div>

                            <div className="judge-detail">
                                <span>Account Role</span>
                                <strong>
                                    {judge?.role || 'Judge'}
                                </strong>
                            </div>

                        </div>
                    )}

                    <div className="judge-notice">
                        <span>ℹ️</span>

                        <p>
                            You can only see competitions assigned to you.
                            Drafts and unpublished scores stay private to you.
                        </p>
                    </div>

                </section>

                <section className="judge-information">
                    <div className="judge-section-heading">
                        <h2>My Assigned Competitions</h2>
                        <p>
                            Open a competition to see its session, eligible
                            teams and your evaluation progress.
                        </p>
                    </div>

                    {competitionsError && (
                        <p>{competitionsError}</p>
                    )}

                    {!isLoading && competitions.length === 0 && (
                        <div className="judge-notice">
                            <span>ℹ️</span>
                            <p>
                                No competitions are assigned to you yet.
                                Workshops are not competitively scored.
                            </p>
                        </div>
                    )}

                    <div className="judge-competition-list">
                        {competitions.map((competition) => (
                            <article
                                className="judge-competition-card"
                                key={competition.id}
                            >
                                <span className="judge-label">
                                    {competition.code} · DAY{' '}
                                    {competition.festivalDay}
                                </span>
                                <h3>{competition.title}</h3>
                                <p>
                                    {competition.venue?.code} —{' '}
                                    {competition.venue?.name}
                                </p>
                                <p>
                                    {competition.attendanceFinalized
                                        ? `Submitted ${competition.progress.submittedCount} of ${competition.progress.eligibleTeamCount} eligible teams (${competition.progress.percentComplete}%).`
                                        : competition.canEvaluateReason}
                                </p>
                                {(competition.resultsPublished ||
                                    competition.evaluationsLocked) && (
                                    <p
                                        className="judge-locked-note"
                                        role="status"
                                    >
                                        🔒 Results published
                                        {competition.resultsVersion
                                            ? ` (version ${competition.resultsVersion})`
                                            : ''}{' '}
                                        — evaluations are locked.
                                    </p>
                                )}
                                <div className="judge-card-actions">
                                    <Link
                                        className="judge-open-button"
                                        to={`/judge/competitions/${competition.id}`}
                                    >
                                        Open competition
                                    </Link>
                                    {(competition.resultsPublished ||
                                        competition.evaluationsLocked) && (
                                        <Link
                                            className="judge-open-button"
                                            to={`/results?eventId=${competition.id}${
                                                competition.resultsVersion
                                                    ? `&version=${competition.resultsVersion}`
                                                    : ''
                                            }`}
                                        >
                                            View Public Results
                                        </Link>
                                    )}
                                </div>
                            </article>
                        ))}
                    </div>
                </section>

            </main>

            <Footer />
        </>
    );
}

export default JudgeDashboard;
