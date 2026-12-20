import { useEffect, useState } from 'react';
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import { useTheme } from '../../Context/ThemeContext';
import { useAuth } from '../../Context/AuthContext';
import './LandingPageComponents.css';

// Slim top navbar (logo, theme switch, sign out) with every menu option
// moved into a left-sided menu. The sidebar is fixed on desktop and
// off-canvas on smaller screens; the toggle in the top bar collapses it
// on desktop and opens/closes it on mobile. All links, role visibility
// and actions are exactly the ones the old overflowing navbar had.
function Navbar() {
  const [menuOpen, setMenuOpen] = useState(
    () => typeof window === 'undefined' || window.innerWidth > 1024
  );
  const { isDark, toggleTheme } = useTheme();
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const closeMenu = () => {
    if (window.innerWidth <= 1024) {
      setMenuOpen(false);
    }
  };

  // Close the off-canvas menu whenever the route changes on mobile.
  useEffect(() => {
    if (window.innerWidth <= 1024) {
      setMenuOpen(false);
    }
  }, [location.pathname]);

  // Let the layout CSS offset page content only while the sidebar is
  // open on desktop; on mobile the sidebar overlays the content.
  useEffect(() => {
    document.body.classList.toggle('sidebar-open', menuOpen);
    return () => document.body.classList.remove('sidebar-open');
  }, [menuOpen]);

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

  const publicLinks = [
    { to: '/', label: 'Home', end: true },
    { to: '/events', label: 'Events' },
    { to: '/results', label: 'Results' }
  ];

  const roleLinks = isAuthenticated ? getRoleLinks() : [];

  const renderLink = (item) => (
    <NavLink
      key={`${item.to}-${item.label}`}
      to={item.to}
      end={Boolean(item.end) || roleLinks.includes(item)}
      onClick={closeMenu}
      className={({ isActive }) =>
        isActive ? 'nav-link active' : 'nav-link'
      }
    >
      {item.label}
    </NavLink>
  );

  return (
    <>
      <header className="site-header">
        <nav className="navbar-container">
          <div className="navbar-left">
            <button
              type="button"
              className={`mobile-menu-btn ${menuOpen ? 'open' : ''}`}
              onClick={() => setMenuOpen((open) => !open)}
              aria-label="Toggle navigation menu"
              aria-expanded={menuOpen}
              aria-controls="site-sidebar"
            >
              <span></span>
              <span></span>
              <span></span>
            </button>

            <Link to="/" className="navbar-logo" onClick={closeMenu} aria-label="TechFest home">
              <div className="logo-box">T</div>
              <div className="logo-text">
                <span>TECH<span className="logo-highlight">FEST</span></span>
                <small>UNIVERSITY TECHNOLOGY FESTIVAL</small>
              </div>
            </Link>
          </div>

          <div className="navbar-auth">
            <button
              type="button"
              className="theme-toggle"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              title="Toggle color theme"
            >
              {isDark ? '☀️ Light' : '🌙 Dark'}
            </button>

            {isAuthenticated && (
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
            )}
          </div>
        </nav>
      </header>

      {menuOpen && (
        <button
          type="button"
          className="sidebar-overlay"
          aria-label="Close navigation menu"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <aside
        id="site-sidebar"
        className={`site-sidebar ${menuOpen ? 'open' : ''}`}
        aria-label="Main menu"
        aria-hidden={!menuOpen}
      >
        {isAuthenticated && (
          <div className="sidebar-user">
            <strong>{user?.name}</strong>
            <span>{user?.role}</span>
          </div>
        )}

        <nav className="sidebar-nav">
          <span className="sidebar-heading">Menu</span>
          <div className="navbar-links">
            {publicLinks.map(renderLink)}
          </div>

          {roleLinks.length > 0 && (
            <>
              <span className="sidebar-heading">{user?.role}</span>
              <div className="navbar-links">
                {roleLinks.map(renderLink)}
              </div>
            </>
          )}

          {!isAuthenticated && (
            <>
              <span className="sidebar-heading">Account</span>
              <div className="sidebar-auth">
                <Link to="/login" className="nav-login" onClick={closeMenu}>
                  Sign In
                </Link>
                <Link
                  to="/register"
                  className="nav-register"
                  onClick={closeMenu}
                >
                  Register <span>→</span>
                </Link>
              </div>
            </>
          )}
        </nav>
      </aside>
    </>
  );
}

export default Navbar;
