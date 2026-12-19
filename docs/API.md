# API documentation

Base URL: the deployed API origin plus `/api`. Locally, set
`VITE_API_BASE_URL` in `Frontend/.env.local` (for example
`http://localhost:3000/api`); the deployed API remains the frontend fallback.
Backend CORS allows the deployed frontend by default and extra origins via
`CORS_ORIGINS` (comma-separated).

All responses are JSON with `success` and, on errors, `message`.
Authenticated routes expect `Authorization: Bearer <token>`.

## Section 1 — Public programme (no login required)

### `GET /api/public/festival`
Festival name, start/end dates, festival clock and the three festival days.

### `GET /api/events/home`
Festival summary and next registration deadlines. Cancelled events are excluded.

### `GET /api/events/venues`
Public venue list (`code`, `name`, `capacity`), sorted by code, including
venues with no scheduled events yet.

### `GET /api/events`
Published events as a three-day programme.

Query parameters (all optional):

| Parameter | Values | Effect |
|---|---|---|
| `day` | `1`, `2`, `3` | Narrows the scheduled programme to that festival day |
| `venue` | venue id or venue code | Narrows the scheduled programme to that venue |
| `format` | `Workshop`, `Competition` | Applies to every section |
| `state` | `Upcoming`, `Open`, `Closed`, `Cancelled` | Applies to every section |
| `q` | text | Matches event title or code |

Day/venue filters only narrow scheduled events. Unscheduled and cancelled
events have no day/venue, so they are always returned in their own sections
(`programme.unscheduledEvents`, `programme.cancelledEvents`) rather than
disappearing; `filters.note` explains this when such a filter is active.

Response includes:

- `events` — flat list, scheduled first in chronological order
  (day, session start, venue code, event code), then unscheduled
  (closing time, code), then cancelled.
- `programme.days[]` — `{ day, venues: [{ venue, events }], events }`.
- `programme.scheduledEvents`, `programme.unscheduledEvents`,
  `programme.cancelledEvents`.
- `venues` — all venues for filter UIs.
- `festival` — name, dates, festival clock.

Each event includes the original fields (`_id`, `code`, `title`, `format`,
`fee`, `capacity`, `occupied`, `vacancies`, `queueSize`, `openingTime`,
`closingTime`, `state`, `festivalDay`, `venue`, `sessionStart`, `sessionEnd`,
`isScheduled`, `scheduleStatus`, `myStatus`) plus additive fields:
`id`, `capacityUnit`, `remainingPlaces`, `remainingPlacesUnit`,
`remainingPlacesLabel`, `requiredVenueSeats`, `isCancelled`, `cancellation`,
and `isRegistrable`.

Remaining places are labelled by unit: workshops report
`participant places`, competitions report `team places`. Cancelled events
report `state: "Cancelled"`, `scheduleStatus: "Cancelled"`,
`isRegistrable: false`, zero remaining places, and a `cancellation` object
(reason, cancelled-at time, previous schedule). They are never presented as
unscheduled. Public payloads never contain participant rosters; `myStatus`
is only the authenticated caller's own status.

Unscheduled published events remain registrable while registration is open.

### `GET /api/events/:id`
One published event with description and organizer name, using the same
fields as above. Cancelled events return their cancellation record and are
not registrable.

### `GET /api/events/:id/cancellation`
Preserved public cancellation record: event code/title/format, reason,
cancelled-at time and previous schedule (day, venue code/name, session).
Returns 404 if the event is not published or not cancelled.

## Section 2 — Venue management (Admin only)

All venue routes require an Admin token. Venue codes are unique
(case-insensitive, letters/numbers, stored uppercase), names are required,
and capacity must be a positive whole number of seats.

Seat rules enforced by the server:

- Workshop: 1 seat per advertised participant place.
- Competition: 4 seats per team the competition can admit, regardless of
  current enrolment.
- A capacity change that would leave any existing scheduled allocation
  without enough seats is rejected with `409` and `affectedEvents`
  (event code/title/format, advertised capacity, day/session, required seats).

### `GET /api/admin/venues`
All venues sorted by code. Each venue keeps the original fields (`_id`,
`code`, `name`, `capacity`, timestamps) and adds `allocations`
(scheduled, non-cancelled events with advertised capacity, capacity unit,
required seats, day and session), `allocationCount`, `maxRequiredSeats`,
`minimumCapacity` (smallest capacity preserving every allocation) and
`headroomSeats`. The admin UI uses this server data to preview reduction
impact; the server re-checks on save.

### `POST /api/admin/venues`
Body: `{ code, name, capacity }`. `201` with the created venue.
Duplicate code returns `409`.

### `PUT /api/admin/venues/:id`
Body: any of `{ code, name, capacity }`. Transactional and coordinated with
scheduling. Rejected with `409` + `affectedEvents` if the proposed capacity
is below the seats required by an existing allocation.

### `DELETE /api/admin/venues/:id`
Deletes a venue with no allocated events. Allocated venues are rejected
with `409` and `affectedEvents`.

## Registration guard (Section 1 correctness)

Workshop registration, team creation and team-entry submission reject
cancelled events. All other registration behaviour is unchanged.

## Section 3 — Event scheduling (Organizer only)

The organizer assigns each owned event to one venue on one of the three
festival days. Sessions start and end on the hour or half hour between
09:00 and 18:00 Pakistan time and must have positive duration. An event
may move but can never revert to unscheduled (there is no unschedule
operation, and null allocation fields are rejected). Back-to-back sessions
are permitted: overlap uses `[start, end)` intervals.

Required venue seats: workshop = advertised participant places;
competition = 4 seats per team it can admit, regardless of enrolment.
Scheduled competitions require exactly three distinct judges; workshops
require none.

Draft (unpublished) events may still be allocated, preserving the existing
organizer workflow; the allocation only becomes public when the event is
published, and a published event awaiting allocation remains registrable
as unscheduled. Cancelled events cannot be scheduled or published, and
once attendance has been opened (or finalized) the allocation is frozen.

### `GET /api/organizer/events/scheduling-options`
Venues and judges, plus festival info. Optional `?eventId=<id>` (must be
an event the caller owns) adds `event` (capacity, unit,
`requiredVenueSeats`, schedule version) and per-venue
`requiredVenueSeats`, `meetsCapacity` and `headroomSeats` so the UI can
warn about too-small venues; the server re-checks on save.

### `GET /api/organizer/events/:id/schedule`
Current allocation for an owned event: original fields (`eventId`,
`eventCode`, `eventTitle`, `format`, `isScheduled`, `festivalDay`,
`venue`, `sessionStart`, `sessionEnd`, `assignedJudges`,
`scheduleVersion`) plus `capacity`, `capacityUnit`,
`requiredVenueSeats`, `isPublished`, `isCancelled`, `attendanceOpened`,
`attendanceFinalized`, `canSchedule` and `cannotScheduleReason`.
Invalid ids return `400`; events owned by someone else return `404`.

### `PUT /api/organizer/events/:id/schedule`
Body: `{ festivalDay (1-3), venueId, sessionStart ("HH:MM"),
sessionEnd ("HH:MM"), expectedScheduleVersion, judgeIds }`.
Session times are Pakistan time on the selected festival day.

- First allocation and every successful move notify all confirmed
  participants of the event, including anyone promoted from the waiting
  list by that allocation/move.
- Resubmitting the identical allocation with the current version is a
  no-op (`schedule.unchanged: true`): the version does not advance and
  no duplicate notifications are sent.
- A request based on an obsolete `expectedScheduleVersion` is rejected
  with `409`, even if the requested time is free. The response includes
  `currentSchedule`, the allocation still in force.
- Venue, confirmed-participant and assigned-judge overlaps are rejected
  with `409` and `conflicts[]`: conflicting event code/title/day/session,
  `conflictTypes`, and `affectedRecords` identifying the venue, the
  judge(s), or this event's own confirmed entry ids that clash. Another
  event's private roster (names, emails, entry details) is never exposed.
  A rejected move leaves the original programme intact.
- Simultaneous incompatible reservations are serialized transactionally;
  only one can succeed.
- Success returns `schedule` with venue, session, judges,
  `scheduleVersion`, `requiredVenueSeats`, `notifiedParticipants` and
  `unchanged`.

Festival dates (`PUT /api/festival/config`, Admin) cannot be changed once
events have been published or scheduled against them (`409`); renaming
the festival remains allowed. Publishing an event or allocating a session
locks the dates.

## Regression baseline and intentional behaviour changes

Baseline: original `main` at `49b1d32`. No backend route, frontend route,
service export or public response field was removed or renamed in
Sections 1–2; new routes/fields are additive. The public events page keeps
search, format/state/day/venue filters and fee/closing sorting; the previous
duplicated "All Published Events" list and its pagination were replaced by
the scheduled/unscheduled/cancelled sections showing each event once.

Intentional changes required by the spec:

- Cancelled events show as cancelled (not unscheduled/open), expose their
  public cancellation record, and cannot be registered for.
- `GET /api/public/festival` no longer requires login (visitors browse
  without an account); authenticated calls keep working.
- Venue capacity cannot be set below existing allocations' required seats,
  even when the new value is an increase over a too-small current capacity.
- Register buttons only appear while registration is actually open.
- Section 3: cancelled events cannot be scheduled/published/unpublished;
  scheduling is frozen once attendance opens; identical schedule
  resubmission is a no-op instead of a version bump plus duplicate
  notifications; festival dates lock after publication/allocation;
  invalid event ids return `400` instead of `500`. Existing scheduling
  routes, fields and the draft-allocation workflow are preserved.
