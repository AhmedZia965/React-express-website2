
import { Link } from 'react-router-dom';
import './LandingPageComponents.css';

function Footer() {
  return (
    <footer className="site-footer">

      <div className="footer-container">

        {/* Festival Information */}
        <div className="footer-about">
          <Link to="/" className="footer-logo">
            <div className="footer-logo-box">T</div>

            <div className="footer-logo-text">
              <span>TECH<span>FEST</span></span>
              <small>UNIVERSITY TECHNOLOGY FESTIVAL</small>
            </div>
          </Link>

          <p className="footer-description">
            Explore innovation, discover new opportunities, and
            connect with technology enthusiasts. Join us in creating
            the future through learning, creativity, and competition.
          </p>

          <div className="footer-profile">
            <span>Festival Profile</span>
            <strong>P15</strong>
          </div>
        </div>

        {/* Quick Links */}
        <div className="footer-column">
          <h3>Quick Links</h3>

          <Link to="/">Home</Link>
          <Link to="/events">Browse Events</Link>
          <Link to="/login">Sign In</Link>
          <Link to="/register">Register</Link>
        </div>

        {/* Festival */}
        <div className="footer-column">
          <h3>Festival</h3>

          <Link to="/events">Workshops</Link>
          <Link to="/events">Competitions</Link>
          <Link to="/events">Upcoming Events</Link>
        </div>

        {/* Account */}
        <div className="footer-column">
          <h3>Your Account</h3>

          <Link to="/login">Participant Login</Link>
          <Link to="/register">Create Account</Link>
          <Link to="/events">Explore Festival</Link>
        </div>

      </div>

      {/* Bottom Footer */}
      <div className="footer-bottom">
        <p>
          © {new Date().getFullYear()} University Technology Festival.
          All rights reserved.
        </p>

        <p className="footer-bottom-tagline">
          Made for innovators. Built for the future.
        </p>
      </div>

    </footer>
  );
}

export default Footer;
