import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';
import { API_BASE_URL } from '../../Services/apiConfig';

import './Events.css';

function Events() {
  const [programme, setProgramme] = useState({
    days: [],
    unscheduledEvents: [],
    cancelledEvents: []
  });
  const [venues, setVenues] = useState([]);
  const [filterNote, setFilterNote] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [format, setFormat] = useState('All');
  const [state, setState] = useState('All');
  const [festivalDay, setFestivalDay] = useState('All');
  const [venue, setVenue] = useState('All');
  const [sortBy, setSortBy] = useState('default');

  // The server is the authority for filtering and ordering. Day/venue
  // filters narrow the scheduled programme; unscheduled and cancelled
  // events come back in their own sections so they never silently vanish.
  useEffect(() => {
    const fetchEvents = async () => {
      try {
        setIsLoading(true);
        setError('');

        const params = {};
        if (search.trim()) params.q = search.trim();
        if (format !== 'All') params.format = format;
        if (state !== 'All') params.state = state;
        if (festivalDay !== 'All') params.day = festivalDay;
        if (venue !== 'All') params.venue = venue;

        const response = await axios.get(`${API_BASE_URL}/events`, { params });

        if (response.data.success) {
          setProgramme(response.data.programme || {
            days: [],
            unscheduledEvents: [],
            cancelledEvents: []
          });
          setVenues(response.data.venues || []);
          setFilterNote(response.data.filters?.note || '');
        } else {
          setError(response.data.message || 'Failed to retrieve events.');
        }
      } catch (fetchError) {
        setError(
          fetchError.response?.data?.message ||
          'Unable to load events. Please try again.'
        );
      } finally {
        setIsLoading(false);
      }
    };

    const timer = setTimeout(fetchEvents, 250);
    return () => clearTimeout(timer);
  }, [search, format, state, festivalDay, venue]);

  const scheduledCount = programme.days.reduce(
    (total, day) => total + day.events.length, 0
  );
  const totalCount =
    scheduledCount +
    programme.unscheduledEvents.length +
    programme.cancelledEvents.length;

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

  // Preserve the previous sort options; they order events within each
  // programme section, while the default keeps chronological order.
  const sortEvents = (list) => {
    if (sortBy === 'default') return list;
    const sorted = [...list];
    if (sortBy === 'fee-low') sorted.sort((a, b) => a.fee - b.fee || a.code.localeCompare(b.code));
    if (sortBy === 'fee-high') sorted.sort((a, b) => b.fee - a.fee || a.code.localeCompare(b.code));
    if (sortBy === 'closing') sorted.sort((a, b) =>
      new Date(a.closingTime) - new Date(b.closingTime) || a.code.localeCompare(b.code));
    return sorted;
  };

  const renderEventCard = (event) => {
    const cancelled = event.isCancelled || event.scheduleStatus === 'Cancelled';
    return (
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
            <strong>{event.fee === 0 ? 'Free' : `PKR ${event.fee}`}</strong>
          </p>

          {!cancelled && (
            <p>
              <span>Registration Closes</span>
              <strong>{formatDate(event.closingTime)}</strong>
            </p>
          )}

          <p>
            <span>Remaining Places</span>
            <strong>
              {event.remainingPlacesLabel ||
                `${event.vacancies ?? 'Not available'} ${
                  event.format === 'Competition' ? 'team places' : 'participant places'
                } remaining`}
            </strong>
          </p>

          <p>
            <span>Schedule</span>
            <strong>{event.scheduleStatus}</strong>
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
                  {event.venue?.code ? ` (${event.venue.code})` : ''}
                </strong>
              </p>
              <p>
                <span>Session (PKT)</span>
                <strong>
                  {formatSessionTime(event.sessionStart)}
                  {' - '}
                  {formatSessionTime(event.sessionEnd)}
                </strong>
              </p>
            </>
          )}

          {cancelled && event.cancellation?.reason && (
            <p>
              <span>Cancellation Reason</span>
              <strong>{event.cancellation.reason}</strong>
            </p>
          )}
        </div>

        <div className="event-card-actions">
          <Link to={`/events/${event._id}`} className="event-details-btn">
            View Details →
          </Link>
          {!cancelled && event.isRegistrable && (
            <Link to={`/events/${event._id}`} className="event-register-btn">
              {event.format === 'Workshop' ? 'Register Now' : 'Join Competition'}
            </Link>
          )}
        </div>
      </article>
    );
  };

  const renderEventGrid = (eventList, emptyText) => (
    <div className="events-grid">
      {eventList.length > 0 ? (
        sortEvents(eventList).map(renderEventCard)
      ) : (
        <div className="events-empty">
          <h3>No Events Available</h3>
          <p>{emptyText}</p>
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
              placeholder="Search events by title or code..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="event-search"
            />

            <select
              value={format}
              onChange={(e) => setFormat(e.target.value)}
              className="event-filter"
              aria-label="Filter by format"
            >
              <option value="All">All Formats</option>
              <option value="Workshop">Workshop</option>
              <option value="Competition">Competition</option>
            </select>

            <select
              value={state}
              onChange={(e) => setState(e.target.value)}
              className="event-filter"
              aria-label="Filter by registration state"
            >
              <option value="All">All States</option>
              <option value="Upcoming">Upcoming</option>
              <option value="Open">Open</option>
              <option value="Closed">Closed</option>
              <option value="Cancelled">Cancelled</option>
            </select>

            <select
              value={festivalDay}
              onChange={(e) => setFestivalDay(e.target.value)}
              className="event-filter"
              aria-label="Filter by festival day"
            >
              <option value="All">All Festival Days</option>
              <option value="1">Day 1</option>
              <option value="2">Day 2</option>
              <option value="3">Day 3</option>
            </select>

            <select
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              className="event-filter"
              aria-label="Filter by venue"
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
              onChange={(e) => setSortBy(e.target.value)}
              className="event-filter"
              aria-label="Sort events"
            >
              <option value="default">Programme Order</option>
              <option value="fee-low">Fee: Low to High</option>
              <option value="fee-high">Fee: High to Low</option>
              <option value="closing">Closing Time</option>
            </select>
          </div>

          {filterNote && <p className="events-filter-note">{filterNote}</p>}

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
                <strong>{totalCount}</strong> events found
                {' '}({scheduledCount} scheduled,{' '}
                {programme.unscheduledEvents.length} unscheduled,{' '}
                {programme.cancelledEvents.length} cancelled)
              </div>

              <section className="festival-programme">
                <div className="section-heading">
                  <h2>Festival Programme</h2>
                  <p>Scheduled events by festival day, venue and session time (PKT).</p>
                </div>

                {programme.days.map((day) => (
                  <section className="festival-day-section" key={day.day}>
                    <h2>Day {day.day}</h2>
                    {day.venues.length > 0 ? (
                      day.venues.map((group) => (
                        <div
                          className="festival-venue-section"
                          key={group.venue?._id || 'unassigned'}
                        >
                          <h3>
                            {group.venue
                              ? `${group.venue.name} (${group.venue.code})`
                              : 'Venue Not Available'}
                          </h3>
                          {renderEventGrid(group.events, 'No scheduled events here.')}
                        </div>
                      ))
                    ) : (
                      renderEventGrid([], 'No scheduled events match your selected filters for this day.')
                    )}
                  </section>
                ))}
              </section>

              <section className="unscheduled-events-section">
                <div className="section-heading">
                  <h2>Unscheduled Events</h2>
                  <p>
                    These published events do not yet have an allocated
                    day, venue or session. They remain available for
                    registration subject to the registration opening and
                    closing times.
                  </p>
                </div>
                {renderEventGrid(
                  programme.unscheduledEvents,
                  'No unscheduled events match your selected filters.'
                )}
              </section>

              {programme.cancelledEvents.length > 0 && (
                <section className="cancelled-events-section">
                  <div className="section-heading">
                    <h2>Cancelled Events</h2>
                    <p>
                      These events were cancelled and are no longer
                      available for registration.
                    </p>
                  </div>
                  {renderEventGrid(programme.cancelledEvents, 'No cancelled events.')}
                </section>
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
