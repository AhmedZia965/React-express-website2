
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import './Events.css';

function Events() {
  const [events, setEvents] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [format, setFormat] = useState('All');
  const [state, setState] = useState('All');
  const [sortBy, setSortBy] = useState('default');
  const [currentPage, setCurrentPage] = useState(1);

  const eventsPerPage = 6;

  useEffect(() => {
    const fetchEvents = async () => {
      try {
        setIsLoading(true);
        setError('');

        const response = await axios.get(
          'https://react-express-website2.onrender.com/api/events'
        );

        if (response.data.success) {
          setEvents(response.data.events);
        } else {
          setError(response.data.message || 'Failed to retrieve events.');
        }

      } catch (error) {
        setError(
          error.response?.data?.message ||
          'Unable to load events. Please try again.'
        );
      } finally {
        setIsLoading(false);
      }
    };

    fetchEvents();
  }, []);

  // Filter events
  const filteredEvents = events
    .filter((event) =>
      event.title.toLowerCase().includes(search.trim().toLowerCase())
    )
    .filter((event) => format === 'All' || event.format === format)
    .filter((event) => state === 'All' || event.state === state);

  // Sort events
  const sortedEvents = [...filteredEvents].sort((a, b) => {
    const codeOrder = b.code.localeCompare(a.code);

    if (sortBy === 'fee-low') {
      return a.fee - b.fee || codeOrder;
    }

    if (sortBy === 'fee-high') {
      return b.fee - a.fee || codeOrder;
    }

    if (sortBy === 'closing') {
      return (
        new Date(a.closingTime) - new Date(b.closingTime) ||
        codeOrder
      );
    }

    const stateOrder = {
      Upcoming: 1,
      Open: 2,
      Closed: 3
    };

    if (stateOrder[a.state] !== stateOrder[b.state]) {
      return stateOrder[a.state] - stateOrder[b.state];
    }

    return (
      new Date(a.closingTime) - new Date(b.closingTime) ||
      codeOrder
    );
  });

  // Pagination
  const totalPages = Math.ceil(sortedEvents.length / eventsPerPage);
  const startIndex = (currentPage - 1) * eventsPerPage;

  const displayedEvents = sortedEvents.slice(
    startIndex,
    startIndex + eventsPerPage
  );

  // Reset pagination when filters or sorting change
  const changeFilter = (setter, value) => {
    setter(value);
    setCurrentPage(1);
  };

  const formatDate = (date) =>
    new Date(date).toLocaleString('en-PK', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Karachi'
    });

  return (
    <>
      <Navbar />

      <main className="events-page">

        <section className="events-heading">
          <span>EXPLORE TECHFEST</span>
          <h1>Discover Festival Events</h1>
          <p>
            Explore workshops and competitions, find your interests,
            and register for exciting opportunities.
          </p>
        </section>

        <section className="events-content">

          <div className="events-toolbar">

            <input
              type="text"
              placeholder="Search events by title..."
              value={search}
              onChange={(e) => changeFilter(setSearch, e.target.value)}
              className="event-search"
            />

            <select
              value={format}
              onChange={(e) => changeFilter(setFormat, e.target.value)}
              className="event-filter"
            >
              <option value="All">All Formats</option>
              <option value="Workshop">Workshop</option>
              <option value="Competition">Competition</option>
            </select>

            <select
              value={state}
              onChange={(e) => changeFilter(setState, e.target.value)}
              className="event-filter"
            >
              <option value="All">All States</option>
              <option value="Upcoming">Upcoming</option>
              <option value="Open">Open</option>
              <option value="Closed">Closed</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => changeFilter(setSortBy, e.target.value)}
              className="event-filter"
            >
              <option value="default">Default Order</option>
              <option value="fee-low">Fee: Low to High</option>
              <option value="fee-high">Fee: High to Low</option>
              <option value="closing">Closing Time</option>
            </select>

          </div>

          {isLoading ? (
            <div className="events-empty">
              <h3>Loading Events...</h3>
              <p>Please wait while we retrieve published events.</p>
            </div>
          ) : error ? (
            <div className="events-empty">
              <h3>Unable to Load Events</h3>
              <p>{error}</p>
            </div>
          ) : (
            <>
              <div className="events-count">
                <strong>{sortedEvents.length}</strong> events found
              </div>

              <div className="events-grid">

                {displayedEvents.length > 0 ? (
                  displayedEvents.map((event) => (
                    <article className="event-card" key={event._id}>

                      <div className="event-card-top">
                        <span className="event-code">{event.code}</span>

                        <span className={`event-state state-${event.state.toLowerCase()}`}>
                          {event.state}
                        </span>
                      </div>

                      <span className="event-format">{event.format}</span>

                      <h2>{event.title}</h2>

                      <div className="event-information">
                        <p>
                          <span>Registration Fee</span>
                          <strong>
                            {event.fee === 0 ? 'Free' : `PKR ${event.fee}`}
                          </strong>
                        </p>

                        <p>
                          <span>Registration Closes</span>
                          <strong>{formatDate(event.closingTime)}</strong>
                        </p>
                      </div>

                      <div className="event-card-actions">

                        <Link
                          to={`/events/${event._id}`}
                          className="event-details-btn"
                        >
                          View Details →
                        </Link>

                        <Link
                          to={`/events/${event._id}`}
                          className="event-register-btn"
                        >
                          {event.format === 'Workshop'
                            ? 'Register Now'
                            : 'Join Competition'}
                        </Link>

                      </div>

                    </article>
                  ))
                ) : (
                  <div className="events-empty">
                    <h3>No Events Available</h3>
                    <p>
                      No published events match your search or filters.
                      Please try changing your filters.
                    </p>
                  </div>
                )}

              </div>

              {totalPages > 1 && (
                <div className="events-pagination">

                  <button
                    disabled={currentPage === 1}
                    onClick={() => setCurrentPage((prev) => prev - 1)}
                  >
                    Previous
                  </button>

                  <span>
                    Page {currentPage} of {totalPages}
                  </span>

                  <button
                    disabled={currentPage === totalPages}
                    onClick={() => setCurrentPage((prev) => prev + 1)}
                  >
                    Next
                  </button>

                </div>
              )}
            </>
          )}

        </section>

      </main>

      <Footer />
    </>
  );
}

export default Events;
