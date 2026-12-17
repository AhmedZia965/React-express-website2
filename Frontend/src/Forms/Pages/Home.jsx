
import { Link } from 'react-router-dom';
import { useAuth } from '../../Context/AuthContext';
import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';
import './Home.css';

function Home() {
  const { isAuthenticated } = useAuth();

  return (
    <>
      <Navbar />

      <main className="home-page">

        {/* Hero Section */}
        <section className="hero-section">
          <div className="hero-content">

            <span className="hero-label">
              UNIVERSITY TECHNOLOGY FESTIVAL
            </span>

            <h1>
              Innovate. Create.
              <span> Compete.</span>
            </h1>

            <p className="hero-description">
              Discover new possibilities, explore emerging technologies,
              participate in exciting competitions, and connect with
              innovators at our University Technology Festival.
            </p>

            <div className="hero-buttons">
              <Link to="/events" className="hero-btn-primary">
                Browse Events <span>→</span>
              </Link>

              {!isAuthenticated && (
                <Link to="/register" className="hero-btn-secondary">
                  Register Now
                </Link>
              )}
            </div>

            <div className="hero-details">
              <div>
                <span className="hero-detail-icon">📅</span>
                <div>
                  <strong>3 Days</strong>
                  <small>Technology Festival</small>
                </div>
              </div>

              <div>
                <span className="hero-detail-icon">🎓</span>
                <div>
                  <strong>University</strong>
                  <small>Student Community</small>
                </div>
              </div>
            </div>

          </div>

          <div className="hero-visual">
            <div className="hero-glow"></div>

            <div className="hero-card">
              <div className="hero-card-top">
                <span>TECHFEST</span>
                <span className="hero-card-dot"></span>
              </div>

              <div className="hero-card-icon">✦</div>

              <h2>Shape the Future</h2>

              <p>
                Where technology meets creativity and innovation.
              </p>

              <div className="hero-card-bottom">
                <span>PROFILE</span>
                <strong>P15</strong>
              </div>
            </div>
          </div>
        </section>

        {/* Festival Highlights */}
        <section className="highlights-section">

          <div className="section-heading">
            <span>THE FESTIVAL</span>
            <h2>Something for Every Innovator</h2>
            <p>
              Learn new skills, challenge yourself, and experience
              technology in action.
            </p>
          </div>

          <div className="highlights-grid">

            <div className="highlight-card">
              <div className="highlight-icon">💡</div>
              <h3>Workshops</h3>
              <p>
                Learn practical skills and explore new technologies
                through interactive sessions.
              </p>
            </div>

            <div className="highlight-card">
              <div className="highlight-icon">🏆</div>
              <h3>Competitions</h3>
              <p>
                Challenge your abilities, demonstrate your talent,
                and compete with other students.
              </p>
            </div>

            <div className="highlight-card">
              <div className="highlight-icon">🚀</div>
              <h3>Innovation</h3>
              <p>
                Share creative ideas, discover opportunities,
                and bring your imagination to life.
              </p>
            </div>

          </div>
        </section>

        {/* Registration CTA */}
        {!isAuthenticated && (
          <section className="home-cta">
            <div>
              <span>YOUR JOURNEY STARTS HERE</span>
              <h2>Ready to Be Part of TECHFEST?</h2>
              <p>
                Explore the events and register to participate
                in the University Technology Festival.
              </p>
            </div>

            <Link to="/register" className="hero-btn-primary">
              Join the Festival →
            </Link>
          </section>
        )}

      </main>

      <Footer />
    </>
  );
}

export default Home;
