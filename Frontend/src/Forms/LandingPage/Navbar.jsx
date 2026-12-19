
import { useState } from 'react';
import { NavLink, Link, useNavigate } from 'react-router-dom';
import { useTheme } from '../../Context/ThemeContext';
import { useAuth } from '../../Context/AuthContext';
import './LandingPageComponents.css';

function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { isDark, toggleTheme } = useTheme();
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();

  const closeMenu = () => setMenuOpen(false);

  const getRoleLinks = () => {
    switch (user?.role) {
      case 'Participant':
        return [
          { to: '/participant', label: 'Dashboard' },
          { to: '/participant/profile', label: 'My Profile' },
          { to: '/participant/schedule', label: 'My Schedule' },
          { to: '/participant/registrations', label: 'My Registrations' },
          { to: '/participant/invoices', label: 'My Statements' },
          { to: '/participant/notifications', label: 'Notifications' },
          { to: '/participant/withdraw-entry', label: 'Withdraw Entry' }
        ];

      case 'Organizer':
        return [
          { to: '/organizer', label: 'Dashboard' },
          { to: '/organizer/events', label: 'Manage Events' },
          { to: '/organizer/attendance', label: 'Attendance' },
          { to: '/organizer/withdraw-entry', label: 'Withdraw Entry' }
        ];

      case 'Admin':
        return [
          { to: '/admin', label: 'Dashboard' },
          { to: '/admin/users', label: 'Manage Users' },
          { to: '/admin/payments', label: 'Payments' },
          { to: '/admin/refunds', label: 'Refunds' },
          { to: '/admin/appeals', label: 'Appeals' },
          { to: '/admin/reports', label: 'Reports' },
          { to: '/admin/audit', label: 'Audit' }
        ];

      case 'Judge':
        return [
          { to: '/judge', label: 'Dashboard' },
          { to: '/judge', label: 'My Competitions' }
        ];

      default:
        return [];
    }
  };

  return (
    <>
      <header className="site-header">
        <nav className="navbar-container">

          {/* Logo */}
          <Link to="/" className="navbar-logo" onClick={closeMenu}>
            <div className="logo-box">T</div>
            <div className="logo-text">
              <span>TECH<span className="logo-highlight">FEST</span></span>
              <small>UNIVERSITY TECHNOLOGY FESTIVAL</small>
            </div>
          </Link>

          {/* Mobile Menu Button */}
          <button
            className={`mobile-menu-btn ${menuOpen ? 'open' : ''}`}
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label="Toggle navigation menu"
            aria-expanded={menuOpen}
          >
            <span></span>
            <span></span>
            <span></span>
          </button>

          {/* Navigation Links */}
          <div className={`navbar-menu ${menuOpen ? 'active' : ''}`}>

            <div className="navbar-links">

              <NavLink
                to="/"
                end
                onClick={closeMenu}
                className={({ isActive }) =>
                  isActive ? 'nav-link active' : 'nav-link'
                }
              >
                Home
              </NavLink>

              <NavLink
                to="/events"
                onClick={closeMenu}
                className={({ isActive }) =>
                  isActive ? 'nav-link active' : 'nav-link'
                }
              >
                Events
              </NavLink>

              <NavLink
                to="/results"
                onClick={closeMenu}
                className={({ isActive }) =>
                  isActive ? 'nav-link active' : 'nav-link'
                }
              >
                Results
              </NavLink>

              {/* Role-Based Navigation */}
              {isAuthenticated && getRoleLinks().map((item) => (
                <NavLink
                  key={`${item.to}-${item.label}`}
                  to={item.to}
                  end
                  onClick={closeMenu}
                  className={({ isActive }) =>
                    isActive ? 'nav-link active' : 'nav-link'
                  }
                >
                  {item.label}
                </NavLink>
              ))}

            </div>

            {/* Authentication Buttons */}
            <div className="navbar-auth">

              <button
                className="theme-toggle"
                onClick={() => {
                  toggleTheme();
                  closeMenu();
                }}
                aria-label="Toggle color theme"
                title="Toggle color theme"
              >
                {isDark ? '☀️ Light' : '🌙 Dark'}
              </button>

              {isAuthenticated ? (
                <>
                  <span className="navbar-user">
                    {user?.name}
                  </span>
                  <button
                    type="button"
                    className="nav-login"
                    onClick={() => {
                      logout();
                      closeMenu();
                      navigate('/login', { replace: true });
                    }}
                  >
                    Sign Out
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="nav-login"
                    onClick={closeMenu}
                  >
                    Sign In
                  </Link>

                  <Link
                    to="/register"
                    className="nav-register"
                    onClick={closeMenu}
                  >
                    Register <span>→</span>
                  </Link>
                </>
              )}

            </div>
          </div>
        </nav>
      </header>
    </>
  );
}

export default Navbar;
