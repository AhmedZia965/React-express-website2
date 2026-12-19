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
  const [festivalDay, setFestivalDay] = useState('All');
  const [venue, setVenue] = useState('All');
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

  const venues = [
    ...new Map(
      events
        .filter((event) => event.isScheduled && event.venue)
        .map((event) => [
          event.venue._id,
          event.venue
        ])
    ).values()
  ];

  // Filter events
  const filteredEvents = events
    .filter((event) =>
      event.title.toLowerCase().includes(search.trim().toLowerCase())
    )
    .filter((event) => format === 'All' || event.format === format)
    .filter((event) => state === 'All' || event.state === state)
    .filter((event) =>
      festivalDay === 'All' ||
      String(event.festivalDay) === festivalDay
    )
    .filter((event) =>
      venue === 'All' ||
      event.venue?._id === venue
    );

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

  // Separate scheduled and unscheduled events
  const scheduledEvents = sortedEvents
    .filter((event) => event.isScheduled)
    .sort((a, b) => {
      const dayDifference = a.festivalDay - b.festivalDay;

      if (dayDifference !== 0) {
        return dayDifference;
      }

      return (
        new Date(a.sessionStart) - new Date(b.sessionStart)
      );
    });

  const unscheduledEvents = sortedEvents.filter(
    (event) => !event.isScheduled
  );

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

  const formatSessionTime = (date) =>
    date
      ? new Date(date).toLocaleTimeString('en-PK', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
          timeZone: 'Asia/Karachi'
        })
      : 'Not available';

  const renderEventCard = (event) => (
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

        <p>
          <span>Available Vacancies</span>
          <strong>{event.vacancies ?? 'Not available'}</strong>
        </p>

        <p>
          <span>Schedule</span>
          <strong>
            {event.isScheduled ? 'Scheduled' : 'Unscheduled'}
          </strong>
        </p>

        {event.isScheduled && (
          <>
            <p>
              <span>Festival Day</span>
              <strong>Day {event.festivalDay}</strong>
            </p>

            <p>
              <span>Venue</span>
              <strong>
                {event.venue?.name || 'Not available'}
              </strong>
            </p>

            <p>
              <span>Session</span>
              <strong>
                {formatSessionTime(event.sessionStart)}
                {' - '}
                {formatSessionTime(event.sessionEnd)}
              </strong>
            </p>
          </>
        )}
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
  );

  const renderEventGrid = (eventList) => (
    <div className="events-grid">
      {eventList.length > 0 ? (
        eventList.map(renderEventCard)
      ) : (
        <div className="events-empty">
          <h3>No Events Available</h3>
          <p>No events match your selected filters.</p>
        </div>
      )}
    </div>
  );

  return (
    <>
      <Navbar />

      <main className="events-page">
        <section className="events-heading">
          <span>EXPLORE TECHFEST</span>
          <h1>Discover Festival Events</h1>
          <p>
            Explore workshops and competitions, browse the
            three-day festival programme, and find your interests.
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
              value={festivalDay}
              onChange={(e) => changeFilter(setFestivalDay, e.target.value)}
              className="event-filter"
            >
              <option value="All">All Festival Days</option>
              <option value="1">Day 1</option>
              <option value="2">Day 2</option>
              <option value="3">Day 3</option>
            </select>

            <select
              value={venue}
              onChange={(e) => changeFilter(setVenue, e.target.value)}
              className="event-filter"
            >
              <option value="All">All Venues</option>
              {venues.map((item) => (
                <option key={item._id} value={item._id}>
                  {item.name} ({item.code})
                </option>
              ))}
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

              <section className="festival-programme">
                <div className="section-heading">
                  <h2>Festival Programme</h2>
                  <p>
                    Browse scheduled events by festival day and venue.
                  </p>
                </div>

                {[1, 2, 3].map((day) => {
                  const dayEvents = scheduledEvents.filter(
                    (event) => event.festivalDay === day
                  );

                  const venueGroups = new Map();

                  dayEvents.forEach((event) => {
                    const venueId = event.venue?._id || 'unassigned';
                    const venueName = event.venue?.name || 'Venue Not Available';

                    if (!venueGroups.has(venueId)) {
                      venueGroups.set(venueId, {
                        name: venueName,
                        events: []
                      });
                    }

                    venueGroups.get(venueId).events.push(event);
                  });

                  return (
                    <section className="festival-day-section" key={day}>
                      <h2>Day {day}</h2>

                      {venueGroups.size > 0 ? (
                        [...venueGroups.entries()].map(([venueId, group]) => (
                          <div className="festival-venue-section" key={venueId}>
                            <h3>{group.name}</h3>
                            {renderEventGrid(group.events)}
                          </div>
                        ))
                      ) : (
                        renderEventGrid([])
                      )}
                    </section>
                  );
                })}
              </section>

              <section className="unscheduled-events-section">
                <div className="section-heading">
                  <h2>Unscheduled Events</h2>
                  <p>
                    These published events do not yet have an allocated
                    venue or session. Registration follows the normal
                    registration opening and closing times.
                  </p>
                </div>

                {renderEventGrid(unscheduledEvents)}
              </section>

              <section className="all-events-section">
                <div className="section-heading">
                  <h2>All Published Events</h2>
                  <p>
                    Browse all published events using search, filters
                    and sorting.
                  </p>
                </div>

                {renderEventGrid(displayedEvents)}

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
              </section>
            </>
          )}
        </section>
      </main>

      <Footer />
    </>
  );
}

export default Events;