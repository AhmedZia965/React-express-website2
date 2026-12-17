
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../Context/AuthContext';
import { getJudgeProfile } from '../../Services/JudgeApi/judgeService';
import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';
import './JudgeDashboard.css';

function JudgeDashboard() {
    const { user, updateUser, logout } = useAuth();
    const navigate = useNavigate();

    const [judge, setJudge] = useState(user);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');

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
                            Your judge account information is displayed below.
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
                            Your judge account has read-only access
                            to identity information.
                        </p>
                    </div>

                </section>

            </main>

            <Footer />
        </>
    );
}

export default JudgeDashboard;
