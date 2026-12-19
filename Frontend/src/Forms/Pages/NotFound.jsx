import { Link } from 'react-router-dom';
import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';
import './NotFound.css';

function NotFound() {
  return (
    <>
      <Navbar />
      <main className="not-found-page">
        <span className="not-found-label">UNIVERSITY TECHNOLOGY FESTIVAL</span>
        <h1>404</h1>
        <p>This page wandered off the festival programme.</p>
        <div className="not-found-actions">
          <Link to="/" className="not-found-primary">Back home</Link>
          <Link to="/events" className="not-found-secondary">Browse events</Link>
        </div>
      </main>
      <Footer />
    </>
  );
}

export default NotFound;
