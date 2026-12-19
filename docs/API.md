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

## Organizer event create and update (Organizer only)

### `POST /api/organizer/events`
Body: `{ code, title, description, format, capacity, fee, openingTime,
closingTime }`. Creates a draft (`201`). Codes are unique
(case-insensitive, letters/numbers, stored uppercase; duplicate `409`),
`format` is `Workshop` or `Competition`, capacity is a whole number
1–24, fee a whole number PKR 0–5000, and opening/closing must fall
within the festival period (Pakistan time) with closing after opening.
Every event carries `eventVersion` (starting at `0`), returned on
create, on `GET /api/organizer/events` and on update, for use as
`expectedEventVersion` below.

### `PUT /api/organizer/events/:id`
Owner only (another organizer's event is `404`). Body: any of
`{ title, description, format, capacity, fee, openingTime,
closingTime }` plus `expectedEventVersion` (the frontend service always sends it) — the
`eventVersion` of the event data the caller loaded. The event `code`
cannot be changed, unknown fields are rejected, and the create-time
validation above still applies (including the festival window). Once
the festival clock reaches opening time only `title` and `description`
may change; a scheduled event's `format` is fixed and a capacity
increase must still fit its allocated venue's seats (workshop: 1 seat
per place; competition: 4 seats per team place).

Version, idempotency, capacity and lock rules:

- A stale `expectedEventVersion` (the event changed since it was
  loaded) is rejected `409` with code `STALE_EVENT_VERSION` and
  `currentEvent`, the event now in force, so the caller can reload it
  and show the server message instead of overwriting the newer edit.
- Resubmitting values identical to the current event is an idempotent
  no-op: `200` with `unchanged: true`, no `eventVersion` bump and no
  duplicate audit record. This also covers an identical retry after a
  lost response, even though its `expectedEventVersion` is by then
  behind the version the first attempt created.
- A real change applies once, increments `eventVersion` by one and
  writes an audit record with actor, festival time and before/after
  values.
- Capacity cannot be reduced below the number of confirmed entries
  (participant places for a workshop, team places for a competition);
  such an update is rejected `409 CAPACITY_BELOW_CONFIRMED` (with `confirmedCount`) and the event is left unchanged. Format changes with existing entries are rejected `400 FORMAT_LOCKED`.
- Edits are locked once attendance has opened (or been finalized) and
  after competition results have been published; locked updates are
  rejected `409 ATTENDANCE_OPENED` / `ATTENDANCE_FINALIZED` /
  `RESULTS_PUBLISHED` and change nothing. Invalid ids are
  `400 INVALID_EVENT_ID`; a malformed version is
  `400 INVALID_EVENT_VERSION`; an update with no editable fields is `400`. A cancelled
  event cannot be edited at all (`409 EVENT_CANCELLED`).

There is currently no organizer event-edit page in the frontend
(Manage Events creates and publishes/unpublishes); the
`updateEvent(eventId, eventData, expectedEventVersion)` service sends
the loaded `eventVersion` as `expectedEventVersion` for any future
edit UI.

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

## Section 4 — Participant schedule, registration and waiting lists

### `GET /api/participant/registrations`
The caller's entries (individual, team member, or original roster member).
Original fields are preserved: `success`, `count`, `allowance`
(`maximum`, `confirmed`, `remaining`), and `registrations` with the full
registration document and populated `event` (code, title, format, capacity,
fee, opening/closing times, `isPublished`, `festivalDay`, `venue`,
`sessionStart`/`sessionEnd` datetimes, `isScheduled`), `participant`,
`captain` and `members`.

Additive fields:

- `allowance.used` / `allowance.limit` mirror `confirmed` / `maximum` (5).
  Only confirmed entries on live (non-cancelled) events consume allowance.
- Each registration adds `scheduleCategory`, `queuePosition` and
  `queueDivision` (alias of the preserved `submissionDivision`).
  `scheduleCategory` is `confirmed-session` (confirmed and allocated a
  session), `unscheduled-commitment` (confirmed, awaiting allocation),
  `waiting`, `cancelled` (event cancelled, whatever the stored status), or
  `other` (draft, withdrawn, expired). `queuePosition` is the 1-based
  position in that event's waiting order for `Waiting` entries, else `null`.
- Each `event` adds `isCancelled`, `cancelledAt`, `scheduleStatus`
  (`Scheduled` / `Unscheduled` / `Cancelled`, as in the public programme),
  `day` (alias of `festivalDay`), and `sessionStartTime` / `sessionEndTime`
  as `"HH:MM"` Pakistan time or `null`; the `sessionStart` / `sessionEnd`
  datetimes, `festivalDay` and `venue` remain.
- `schedule` groups the same enriched registrations:
  `confirmedSessions` (chronological by session start, then day, then event
  code), `unscheduledCommitments` (closing time, then code),
  `waitingEntries` (closing time, code, queue position), `otherEntries`
  (drafts, withdrawn/expired and cancelled-event entries — never presented
  as commitments), and `allowance` (same object as top level).

### Registration rules (workshops and competition teams)

- Cancelled or unpublished events, and times outside the festival-clock
  registration window (`openingTime <= clock < closingTime`), are rejected
  on workshop registration, team creation, team submission, invitations
  (invite/respond/revoke), leaving a team and captain transfer.
- Unscheduled published events remain registrable while registration is open.
- A participant may hold only one active (draft/waiting/confirmed) entry
  per event, individually or as a team member.
- Confirmation requires a vacancy, every member below the 5 confirmed-entry
  allowance, and no member with an overlapping confirmed session
  (`[start, end)`; back-to-back is allowed). If the event is full the entry
  queues instead — allowance and schedule conflicts do not block queueing,
  only confirmation. If a place is vacant but confirmation is blocked, the
  request is rejected and a draft team stays draft.
- Before any new confirmation, waiting lists are settled, so an eligible
  queued entry is never leapfrogged. Simultaneous registrations for the
  last place are serialized: one confirms, the rest queue.
- Every confirmation (immediate or by promotion) creates exactly one
  invoice and notifies every member.

### Waiting-list settlement

Settlement runs transactionally after withdrawals (participant and
organizer), schedule allocation/moves, event cancellation, festival-clock
processing, and before new registrations/team submissions. (Event capacity
can only change before registration opens, so it needs no trigger.)

- Events settle latest `closingTime` first; equal closing times settle by
  event code ascending. Allowance is consumed immediately within the
  settlement, so one participant cannot be promoted past 5 confirmed
  entries across events.
- Within an event the queue order is division **B > A > C**, then
  `submittedAt`, then `submissionSequence`. This is the same order reported
  as `queuePosition`.
- Entries blocked by allowance, a schedule conflict or a duplicate active
  entry are skipped but retain their queue place; later eligible entries
  may still be promoted. A skipped entry is promoted by a later settlement
  once it becomes eligible and a place is free.


## Section 5 — Invoices and payments

Every confirmed entry has exactly one invoice, including entries confirmed
while the event is still unscheduled and entries promoted from the waiting
list. The charge is fixed at the original confirmation time (for a promoted
entry, the promotion time — not when it joined the queue) and is never
recalculated by later moves or duplicate confirmation paths:

- Confirmation strictly before the midpoint of the event registration
  window (`openingTime`–`closingTime`) gets a 20% discount; confirmation at
  or after the midpoint pays the full fee.
- The resulting charge is rounded to the nearest whole rupee, halves up,
  using exact integer arithmetic. `discountAmount = originalFee - charge`.
- A zero charge is settled immediately (`status: "Paid"`, zero balance) and
  accepts no payment.
- The statement snapshot is the submitted roster (`originalMembers` for
  teams). Every member on it keeps statement access after withdrawal or
  cancellation. Only the workshop entrant or the captain recorded at
  confirmation (`paymentAuthorizedUser`) may submit payment.
- Payments are simulated; no real payment is involved. A submission must be
  for the entire outstanding balance. Only one submission may be pending per
  entry. References are unique across the festival after trimming and
  ignoring case, including after rejection or voiding, so a replacement
  submission needs a fresh reference. Settled and voided invoices accept no
  further payments.
- An identical submission retry (same entry, payer, reference and amount)
  returns the one recorded payment with `200` and `idempotentReplay: true`,
  without repeating financial, audit or notification effects — even if it
  has since been verified, rejected or voided. Repeating a verification, or
  a rejection with the same reason, likewise returns the recorded outcome;
  the opposite decision is rejected with `409`.
- Simultaneous submissions and simultaneous verify/reject decisions are
  serialized transactionally: one pending payment and one review decision
  win, and balances never go negative or exceed the charge.
- Invoice issue, payment submission, verification and rejection write audit
  records with actor (System for invoice issue), festival time and
  before/after values. Audit retrieval is Section 11.

Error responses keep `success: false` and `message`, and add a stable
`code`: `INVALID_INVOICE_ID`, `INVOICE_NOT_FOUND`,
`PAYMENT_NOT_AUTHORIZED`, `INVALID_PAYMENT_AMOUNT`,
`PAYMENT_REFERENCE_REQUIRED`, `INVALID_PAYMENT_REFERENCE`,
`PAYMENT_REFERENCE_TAKEN`, `PAYMENT_ALREADY_PENDING`,
`PAYMENT_AMOUNT_MISMATCH`, `INVOICE_SETTLED`, `INVOICE_VOIDED`,
`INVALID_PAYMENT_ID`, `PAYMENT_NOT_FOUND`, `PAYMENT_ALREADY_REVIEWED`,
`PAYMENT_VOIDED`, `REJECTION_REASON_REQUIRED`,
`REJECTION_REASON_TOO_LONG`.

### `GET /api/participant/invoices` (Participant only)
The caller's statements from the submitted-roster snapshot, including
withdrawn and cancelled entries. Original invoice fields are preserved;
each invoice adds `entryStatus`, `verifiedAmount`, `charge`,
`outstandingBalance`, `isSettled`, `isVoided`, `isPaymentAuthorized`,
`refundStillDue`, `payments`, `refunds`, `refundInstallments` and a composed
`statement` object.

### `GET /api/participant/invoices/:invoiceId` (Participant only)
One statement the caller is entitled to, as
`{ success, invoice, statement, payments, refunds, refundInstallments }`.
`statement` contains `originalFee`, `discountPercentage`,
`discountAmount`, `charge`/`amountDue`, `verifiedAmount`, `amountPaid`,
`balanceDue`/`outstandingBalance`, `status`, `entryStatus`, `isSettled`,
`isVoided`, `voidedAt`, `voidReason`, `refundEntitlement`,
`refundPercentage`, `refundPaid`, `refundInstallmentsTotal`, `refundDue`/
`refundStillDue`, `confirmedAt`, `issuedAt`, `paymentAuthorizedUser`,
`isPaymentAuthorized`, `payments` and `refundInstallments`. Each payment
includes reference, amount, status, submitted/reviewed times, rejection
reason, voided time/reason and `cancellationContext`
(`eventCancelled`, `cancelledAt`, `verifiedBeforeCancellation`,
`pendingAtCancellation`, `label`), distinguishing a payment verified
before cancellation from one pending at cancellation and voided by it.
Refund installments include transaction ID, amount, reason and recorded
time. Invoices the caller is not on the submitted roster for return `404`.

### `POST /api/participant/invoices/:invoiceId/payments` (Participant only)
Body: `{ amount, reference }`. `201` with the pending payment, or `200`
with `idempotentReplay: true` for an identical retry. Amount must equal the
entire outstanding balance (`409 PAYMENT_AMOUNT_MISMATCH` otherwise).
Only the recorded payer may submit (`403 PAYMENT_NOT_AUTHORIZED`).

### `GET /api/admin/payments/pending` (Admin only)
Pending submissions, oldest first, with participant, event, entry, invoice
summary, entry status and cancellation context. Original fields preserved.

### `GET /api/admin/payments` (Admin only)
Payment history for review context. Optional query parameters: `status`
(`Pending`, `Verified`, `Rejected`, `Voided`, `All`), `q` (reference,
entry/event ids, event code/title, team name, participant name/email),
`entryId`, `eventId`, `invoiceId`, `reference` (trimmed, case-insensitive)
and `limit` (default 200, maximum 500). Returns
`{ success, count, total, payments }`, newest first. Full financial reports
and entry/reference statement lookup are Section 11.

### `PUT /api/admin/payments/:paymentId/verify` (Admin only)
Verifies a pending payment whose amount equals the entire outstanding
balance, settles the invoice and notifies the submitted roster. Repeating
the verification returns the recorded outcome with
`idempotentReplay: true`. Voided/settled invoices and already-reviewed
payments are rejected with `409`.

### `PUT /api/admin/payments/:paymentId/reject` (Admin only)
Body: `{ reason }` (required, maximum 500 characters). Rejection leaves the
balance unchanged, keeps the reference reserved and notifies the submitted
roster. Repeating the identical rejection returns the recorded outcome;
a different reason or the opposite decision is rejected with `409`.

## Section 6 — Attendance management

Attendance opens only for a published, scheduled, non-cancelled event
after registration closes, using the festival clock. Opening snapshots
(freezes) the venue, session, assigned judges and confirmed roster
(original submitted team rosters with the recorded captain). After
opening, the event cannot be rescheduled, unpublished, cancelled or
deleted, and entries cannot be withdrawn. Every confirmed member must
be marked Present or Absent before finalization; only members of fully
settled entries may be Present. "Fully settled" is reconciled, not
trusted from invoice status alone: the invoice must be `Paid`, not
voided, with zero balance, recorded paid amount covering the charge,
and verified payments covering the charge (a zero charge is settled).
Final attendance cannot be revised. Competition qualification is
calculated at finalization: the recorded captain must be present and
at least `ceil(75% of the submitted roster)` members present, captain
counted once. Excluded teams carry the reason and receive no rank
(ranking is Section 9). Workshops record attendance without
competitive qualification (`qualification.status: "NotApplicable"`).
Open, update and finalize write audit records with actor, festival
time and before/after values (retrieval is Section 11).

### `GET /api/organizer/events` (Organizer only)
Existing event fields preserved (including `eventVersion`, the value
to send back as `expectedEventVersion` when updating the event); each
event adds `attendanceOpened`,
`attendanceFinalized`, `attendanceStatus`
(`NotOpened`/`Open`/`Finalized`), `attendanceVersion`,
`canOpenAttendance` and `canOpenAttendanceReason`.

### `POST /api/organizer/events/:id/attendance/open` (Organizer only)
Opens attendance (`201`). Repeating the call is idempotent: it returns
the recorded attendance with `200` and `alreadyOpened: true`, without
repeating audit or other effects. Response `attendance` is the DTO
below, plus the historical `totalEntries`/`totalParticipants`.

### `GET /api/organizer/events/:id/attendance` (Organizer only)
When not opened: `404` with `attendance: null`, `attendanceStatus`,
`canOpen`, `canOpenReason` and an event summary. When opened:
`attendance` DTO with frozen `schedule`, `openedBy`/`openedAt`,
`finalizedBy`/`finalizedAt`, `attendanceVersion`, `canEdit`,
`canFinalize` (+ reasons), `pendingCount`, `summary`, and `entries`.
Each entry adds `originalCaptain`, `submittedRosterSize`,
present/absent/pending counts, `requiredPresentCount`,
`captainPresent`, `eligibilityStatus`, `exclusionReason`,
`qualification` and `payment` (including `verifiedAmount`,
`isFullySettled`, `settlementReason`); each member adds `isCaptain`,
`canBeMarkedPresent` and `presentUnavailableReason`. Original fields
are preserved.

### `PUT /api/organizer/events/:id/attendance` (Organizer only)
Body: `{ updates: [{ registrationId, participantId, status }],
expectedAttendanceVersion }` where status is `Present` or `Absent`.
`expectedAttendanceVersion` is required — the `attendanceVersion` of
the attendance record the caller loaded (`0` for a freshly opened
record); omitting it is rejected. Only frozen-roster members can be
marked; Present requires a fully settled entry. A stale
`expectedAttendanceVersion` is rejected `409` with
`currentAttendance`, so the caller reloads the current record (and
its version) before saving again. Repeating identical decisions is a no-op
(`unchanged: true`, no version bump or duplicate audit), including
after finalization; a conflicting change after finalization is `409`.

### `PUT /api/organizer/events/:id/attendance/finalize` (Organizer only)
Body: `{ expectedAttendanceVersion }` — required, exactly as for the
attendance update above; a stale value is rejected `409` with
`currentAttendance`. Rejected while any member is
Pending, or if a Present member's entry is not fully settled.
Finalizes, records qualification/exclusion per competition entry and
locks the record. Repeating finalization returns the recorded outcome
with `alreadyFinalized: true` and does not repeat audit/effects.

### `GET /api/participant/attendance` (Participant only)
The caller's own attendance outcomes only (entries whose frozen roster
includes the caller): own Present/Absent/Pending status, frozen
schedule, team qualification/exclusion reason and counts. No other
entry's roster and no member emails are exposed.
`GET /api/participant/registrations/:registrationId/attendance`
returns the single own outcome or `404`. The same outcome is embedded
additively as `attendance` on each registration returned by
`GET /api/participant/registrations`.

## Section 7 — Withdrawals, refunds and event cancellation

Voluntary withdrawal refunds 90% of verified payments; organizer
withdrawal (reason required) refunds 100%. Both round to the nearest
rupee, halves up, void the outstanding balance and any pending payment
submission, keep the submitted roster's statement access, and trigger
waiting-list settlement elsewhere. A later registration is a new entry
with its own statement. Waiting entries have no invoice or refund.
Repeating a withdrawal returns the recorded outcome
(`idempotentReplay: true`) without repeating refund, notification or
settlement effects; an organizer retry with a different reason, or on
an entry withdrawn another way, is `409 ENTRY_ALREADY_WITHDRAWN`.
Entries cannot be withdrawn after attendance opens or registration
closes (an identical retry still returns the recorded outcome).

The administrator may cancel a published event until attendance opens
(drafts cannot be cancelled; delete a draft instead). Cancellation
releases venue and judges, withdraws active entries, expires pending
invitations, removes the session from active schedules, preserves the
public cancellation record, voids unpaid balances and pending payments,
notifies every affected entrant/invitee plus the organizer and released
judges, and settles eligible waiting claims in other events without
admitting anyone to the cancelled event. Every verified payment for the
cancelled event becomes fully refundable — including previously
withdrawn entries — replacing any earlier entitlement and deducting
installments already paid (recomputed from refund records). A cancelled
event cannot reopen: registration, team creation/submission,
invitations, scheduling, editing, publish/unpublish, attendance,
payment submission/verification and deletion are all rejected.
Repeating cancellation returns the recorded cancellation with
`alreadyCancelled: true` and repeats no effects. Payment history and
statements distinguish a payment verified before cancellation from one
pending at cancellation and voided by it (`cancellationContext`).

Refund installments each carry a distinct transaction ID (trimmed,
case-insensitive), cannot exceed the unpaid entitlement, and cannot
reuse a payment reference or another refund's transaction ID for a
different operation (`409 TRANSACTION_ID_REUSED`). An identical
installment retry returns the recorded installment with
`idempotentReplay: true`. Simultaneous installments, withdrawals,
cancellation and payment verification are serialized transactionally so
balances and capacity limits hold and one consistent outcome is
recorded. Withdrawal, cancellation, refund and automated settlement
promotion write audit records with actor (System for settlement),
festival time and before/after values; audit retrieval is Section 11.

### `PUT /api/participant/registrations/:registrationId/withdraw` (Participant only)
Workshop entrant or team captain. Returns `registration` with
`previousStatus`, `status`, `withdrawnAt`, `withdrawalType`,
`refund { invoiceId, verifiedTotal, refundPercentage,
refundEntitlement, refundPaid, refundDue, voidedPayments }` and
`promotedCount`.

### `PUT /api/organizer/events/:id/entries/:registrationId/withdraw` (Organizer only)
Body: `{ reason }` (5–500 characters). Same refund shape at 100%, plus
`registration.withdrawalReason`. The roster receives withdrawal and
refund-entitlement notifications.

### `POST /api/admin/events/:id/cancel` (Admin only)
Body: `{ reason }` (5–500 characters, shown publicly). Returns
`cancellation` with affected entries/invoices, expired invitations,
voided payments, released venue/judges, notified organizer/judges,
per-invoice verified totals/entitlements/due, waiting-list settlement
and `alreadyCancelled`.

### `GET /api/events/:id/cancellation` (public)
Preserved public cancellation record (Section 1).

### `GET /api/admin/refunds` (Admin only)
Refund workspace: invoices with an entitlement or voided, each with
payer/roster, entry status, verified amount, entitlement, paid and due
(recomputed from installments), installment history and payment
history, plus `totals`. Optional filters: `q`, `eventId`, `invoiceId`,
`entryId`, `onlyDue=true`.

### `POST /api/admin/invoices/:invoiceId/refunds` (Admin only)
Body: `{ amount, transactionId, paymentId? }`. Records one installment
(`201`, or `200` with `idempotentReplay: true` for an identical retry).
`paymentId` optionally allocates against a verified payment of the
same invoice, capped at that payment's amount.

### `DELETE /api/admin/events/:id` (Admin only)
Only draft events with no confirmed/waiting entries, invoices,
payments, refunds, attendance or cancellation history can be deleted.
Published/cancelled/financially active events return
`409 EVENT_DELETE_FORBIDDEN`; cancel instead to preserve history.
`GET /api/admin/events` adds per-event entry/invoice/refund aggregates
plus `canCancel`/`canDelete` and reasons, and cancelled events report
`status: "Cancelled"`.

### Notifications
`GET /api/participant/notifications` and
`PUT /api/participant/notifications/:notificationId/read` (existing
endpoints) now have a participant UI at `/participant/notifications`.
Organizer/judge cancellation notifications are recorded server-side;
their dedicated inboxes belong to later sections.

## Section 8 — Competition judges and evaluations

Each scheduled competition has exactly three distinct judges selected by
its organizer during scheduling (workshops have none and are never scored).
Assignments become fixed when the first evaluation is submitted: scheduling
requests that would change the panel then return `409`. A judge only ever
sees competitions they are assigned to, the eligible teams (attendance-final
qualified teams), excluded teams with their exclusion reason, and their own
drafts/submissions. Drafts and unpublished submissions are private to their
author; organizers see submitted counts only, never scores. Scores are whole
numbers 0–100 for Design, Execution and Impact. Drafts may be partial and
never replace a submitted score. Submissions require all three scores, are
preserved as numbered versions with author and festival time, and may be
revised until results publication locks them (Section 9). Identical retries
return the recorded outcome (`idempotentReplay: true`) with no duplicate
version or audit record; audit records contain the act and version only,
never score values. `expectedEvaluationVersion` is required on both
draft save and submission — the `evaluationVersion` of the evaluation
the caller loaded (`0` before the first draft/submission); omitting
it is rejected. A stale value returns
`409 STALE_EVALUATION_VERSION` with `currentEvaluation`, so the
caller reloads the current evaluation (and its version) first.

### `GET /api/judge/profile` (Judge only)

The judge's own identity. This route is now wired (the frontend service
already called it).

### `GET /api/judge/competitions` (Judge only)

Assigned scheduled competitions with day, venue, session, attendance state
and personal progress (`eligibleTeamCount`, `submittedCount`, `draftCount`,
`remainingCount`, `percentComplete`).

### `GET /api/judge/competitions/:eventId` (Judge only, assigned)

Session details, `eligibleTeams` (team name, captain name, roster/present/
required counts, own evaluation state) and `excludedTeams` with
`exclusionReason`. Unassigned competitions return `403 NOT_ASSIGNED`;
workshops return `409 WORKSHOP_NOT_SCORED`. No member emails are exposed.

### `PUT /api/judge/competitions/:eventId/teams/:registrationId/draft`

Body `{ scores: { design?, execution?, impact? },
expectedEvaluationVersion }` (version required, see above).
Partial private draft; `null` clears a criterion. Requires final attendance
and an eligible team (`409 ATTENDANCE_NOT_FINAL` / `409 TEAM_NOT_ELIGIBLE`).

### `POST /api/judge/competitions/:eventId/teams/:registrationId/submit`

Body `{ scores: { design, execution, impact },
expectedEvaluationVersion }` (version required, see above).
Submits or revises; each version is preserved. Locked evaluations return
`409 EVALUATION_LOCKED`.

### `GET /api/judge/competitions/:eventId/teams/:registrationId/evaluation`

The judge's own current evaluation plus `history` of submitted versions
(version, scores, submittedBy, submittedAt).

### `GET /api/organizer/events/:id/evaluation-progress` (Organizer only, owner)

Assigned judges, `assignmentsFixed`, eligible/excluded counts,
`expectedSubmissions`, `submittedSubmissions`, per-team submitted counts and
`readyForPublication`. Contains no scores.

## Section 9 — Competition results and rankings

Results are published by the owning organizer once a competition is
published, scheduled, not cancelled, attendance is final, at least one
team qualified, exactly three judges are assigned, and every qualified
team has submitted evaluations from all three judges. Publication
computes each qualified team's criterion averages from the three judges'
submitted scores and a weighted total — Design 20%, Execution 45%,
Impact 35% — using exact rational arithmetic (no floating point, no
intermediate rounding). Averages and totals are displayed to two decimal
places, rounding halves up. Teams are ranked by unrounded weighted
total descending, then unrounded Execution average descending, then
earlier submission order; ranks are consecutive (1, 2, 3, ...) and never
shared. Teams excluded at attendance finalization are listed with their
exclusion reason and qualification counts and receive no rank.

Each publication is an immutable, versioned record (version 1 is the
initial publication; a successful appeal in Section 10 will create the
next version rather than editing history). Earlier versions stay
retrievable with `?version=N`. Publishing locks all of the competition's
evaluations (drafts, submissions and revisions then return
`409 EVALUATION_LOCKED`), notifies every member of each qualified team
exactly once (`ResultsPublished`), and writes an audit record containing
the actor, festival time and version but never scores. Repeating or
racing the publish request returns the existing publication with
`200` and `idempotentReplay: true` (the first publish returns `201`),
with no duplicate version, notifications or audit record.

Privacy: before publication, public and participant result reads return
`404 RESULTS_NOT_PUBLISHED` and expose no scores, averages or rankings;
organizers only ever see readiness blockers and missing-evaluation
counts. Published public results contain team names, ranks, criterion
averages and totals as two-decimal strings, plus excluded teams' reason
and counts — never rosters, emails or individual judge scores.
Participants only see their own team's outcome.

### `POST /api/organizer/events/:id/results/publish` (Organizer only, owner)

Publishes version 1 (`201`, or `200` idempotent replay). Foreign events
return `404`. Workshops, cancelled/unpublished/unscheduled events,
non-final attendance, no qualified teams, a panel other than three
judges, or missing evaluations return `409` with `blockers` (stable
`code` + `message`) and `readiness`, whose `missingEvaluations` entries
are counts only (`registrationId`, `teamName`, `submittedCount`,
`requiredCount`, `missingCount`). Response: `{ success,
idempotentReplay, result, results }` where `result` is the published
version (see public DTO below) and `results` is the publication state
plus readiness.

### `GET /api/organizer/events/:id/results` (Organizer only, owner)

`{ success, result, results }`: `results` carries `resultsPublished`,
`currentVersion`, `firstPublishedAt`, `publishedAt`,
`availableVersions`, `readiness`, `current` (the current published
version or `null`) and `versions` (per-version summaries).

### `GET /api/organizer/events/:id/evaluation-progress` (existing)

Additively gains `progress.results` with the same publication state and
readiness; all existing fields are preserved and still contain no scores.

### `GET /api/events/results/competitions` (public)

Only competitions with published results: `eventId`, `eventCode`,
`eventTitle`, `currentVersion`, `firstPublishedAt`, `publishedAt`,
`availableVersions`, ranked/excluded counts and the current `winner`.

### `GET /api/events/:id/results?version=N` (public)

Current published version by default, or version `N`. `result` contains
event identity, `version`, `currentVersion`, `isCurrentVersion`,
`firstPublishedAt`, `publishedAt`, `source`, `availableVersions`,
`rankings` (`rank`, `registrationId`, `teamName`, `criterionAverages`
`{ design, execution, impact }` and `totalScore`, all two-decimal
strings) and `excludedTeams` (`registrationId`, `teamName`,
`exclusionReason`, `presentCount`, `requiredPresentCount`,
`submittedRosterSize`, `captainPresent`). Unpublished:
`404 RESULTS_NOT_PUBLISHED`; malformed version: `400 INVALID_VERSION`;
unknown version: `404 RESULT_VERSION_NOT_FOUND`.

### `GET /api/participant/results` (Participant only)

The caller's own current-version outcomes, one per competition whose
submitted roster they were on: `status` (`Ranked`/`Excluded`), own
`rank`, `criterionAverages` and `totalScore`, or the exclusion reason
and qualification counts.

### `GET /api/participant/registrations/:registrationId/result?version=N`

The caller's own outcome for one registration (submitted-roster members
only; non-members get `404 RESULT_NOT_FOUND`). Before publication a
member gets `404 RESULTS_NOT_PUBLISHED` with no scores. Version handling
matches the public endpoint.

Judge competition summary/detail responses additively gain
`resultsPublished`, `resultsVersion` and `evaluationsLocked`.

## Section 10 — Appeals and result revisions

The recorded captain of a ranked team may challenge one criterion
(`design`, `execution` or `impact`) once per competition, with written
grounds (10–1000 characters). The appeal window is
`[firstPublishedAt, firstPublishedAt + 24 festival hours)`: the closing
instant is excluded, a later republication never restarts the window
(every version carries the original `firstPublishedAt`), and a timely
appeal stays actionable after the window closes. Excluded/unranked
teams cannot appeal; other roster members can read their team's appeal
but only the recorded captain may submit it. Grounds and ruling
reasons are visible only to the team's submitted roster and admins —
never in public results or audit details.

An admin rules once per appeal, always with reasons. The ruling must
name the ranking version it reviewed (`expectedResultVersion`); if a
newer version has since been published the ruling is rejected with
`409 SUPERSEDED_RANKING` and the current version, so the admin reviews
the current ranking before ruling. Acceptance requires a certified
whole score from 0 to 100 that differs from the exact current disputed
average (an average of 80.33 accepts 80; an average of exactly 80.00
does not). The certified score replaces that criterion average — judge
records are never edited — totals are recomputed with the exact
rational maths, every team is reranked, and exactly one new immutable
version is published with `source: "Appeal"` and the appeal reference.
Rejection publishes nothing. Identical submission/ruling retries
return the recorded outcome (`idempotentReplay: true`) with no
duplicate version, notifications or audit records; a different second
appeal or ruling returns `409`. The appellant is notified of the
ruling, and on acceptance every other member whose rank or displayed
score changed is notified once (`ResultsRevised`). Appeal submission,
rulings and republication write audit records with actor, festival
time and before/after values; earlier versions and rulings are
preserved.

### `POST /api/participant/registrations/:registrationId/appeal` (Participant only)

Body `{ criterion, grounds }`. `201` with `{ success,
idempotentReplay, appeal }` (`200` on identical retry). Errors:
`403 NOT_RECORDED_CAPTAIN`, `404` for non-members,
`409 NOT_RANKED`, `409 APPEAL_WINDOW_NOT_OPEN`,
`409 APPEAL_WINDOW_CLOSED`, `409 APPEAL_ALREADY_SUBMITTED`,
`400` for an invalid criterion or grounds.

### `GET /api/participant/appeals` (Participant only)

`{ success, count, appeals }` for teams whose submitted roster the
caller was on, including status and any ruling.

### `GET /api/participant/registrations/:registrationId/appeal` (Participant only)

Submitted-roster members only (`404` otherwise). `{ success, appeal,
appealWindow, canAppeal, canAppealReason, canAppealReasonCode,
isRecordedCaptain, result }`, where `appeal` is `null` until one is
submitted and `result` summarises the caller's ranking state.

### `GET /api/admin/appeals?event=&status=&q=` (Admin only)

Appeal queue with optional event (id or code), status
(`Pending`/`Accepted`/`Rejected`) and free-text filters. Each appeal
carries the appellant, team, criterion, grounds, submitted time,
challenged and current result versions, current rank and the disputed
average display.

### `GET /api/admin/appeals/:appealId` (Admin only)

`{ success, appeal, currentResult, appealWindow }` — the appeal with
the current published ranking for fresh review.

### `PUT /api/admin/appeals/:appealId/rule` (Admin only)

Body `{ decision: "Accepted" | "Rejected", reasons,
certifiedScore, expectedResultVersion }` (`certifiedScore` only when
accepting). Returns `{ success, idempotentReplay, appeal, result }`
where `result` is the new version on acceptance or the current
version otherwise. Errors: `400 INVALID_CERTIFIED_SCORE`,
`400 CERTIFIED_SCORE_UNCHANGED`, `409 SUPERSEDED_RANKING` (with
`currentResultVersion`), `409 ALREADY_RULED`.

## Section 11 — Financial reports and audit history

All endpoints in this section are Admin only. Money is always whole
rupees and is recomputed from source records: verified receipts count
`Verified` payments only (pending/rejected/voided are not receipts),
refunds paid sums refund installments, and refunds outstanding sums
`max(0, refundEntitlement − installments)` per invoice, so drifted
stored totals cannot distort a report. Cancelled events and
withdrawn/expired entries remain in financial scope.

### `GET /api/admin/reports/financial?organizerId=&eventId=&page=&limit=`

Joint organizer + event filtering: either filter, both together, or
neither. Malformed ids return `400`; a well-formed unknown organizer
(or a non-organizer user) or event returns `404`. If both exist but
the event belongs to another organizer, the joint scope is empty with
zero totals and the filters echoed. Returns `filters`, `summary`
(zero-filled `entryCountsByStatus`, `totalEntries`,
`verifiedReceipts`, `refundsPaid`, `refundsOutstanding`,
`refundEntitlement`, `netCashRetained` = receipts − refunds paid),
`byEvent` and `byOrganizer` breakdown rows carrying the same metrics,
a paginated `entries` detail list (names only, no emails), and
`pagination`. Page/limit apply only to `entries`; totals always
reconcile over the full filtered scope.

### `GET /api/admin/reports/history?entryId=` or `?reference=`

Exactly one lookup key is required (`400` for neither/both, invalid
entry id, or an unknown entry/reference `404`). Payment references
match after trimming and ignoring case, and both keys return the
identical history: entry, event, organizer, payer and roster names,
the full statement (original fee, discount, charge, verified amount,
balance, refund entitlement, installments, refund still due),
payment/refund history with cancellation context, and the entry's
sanitized audit trail. An entry that was never confirmed returns
`200` with `statement: null` and an explanatory `statementMessage`.
Aliases: `GET /api/admin/reports/history/entry/:entryId` and
`GET /api/admin/reports/history/reference/:reference`.

### `GET /api/admin/audit?eventId=&action=&entityType=&actorType=&from=&to=&page=&limit=`

Trace allocations, payments, cancellations, rulings and every other
audited action, filtered jointly by event and action (plus entity
type, actor type and festival-time range; `YYYY-MM-DD` bounds are
Pakistan-time calendar days). Rows carry the action, entity, event,
actor (name/role) or `System` for automated actions such as
waiting-list promotion and clock expiry, festival time, and
before/after/details values. Audit payloads are sanitized on the way
out: scores, appeal grounds, rosters, emails and credentials never
appear, while allocation, payment, cancellation and ruling values
are preserved. The response includes an `actions` catalogue with
counts for building filter dropdowns, plus `pagination`. Audit
records outlive deleted draft events, so a well-formed event id with
no matching event still returns its trail.

Audit writes now cover scheduling allocation/moves, event
publish/unpublish, venue create/update/delete, direct entry
confirmation/waiting, and festival-clock invitation/waiting expiry
(as `System`), alongside the existing invoice, payment, refund,
withdrawal, cancellation, attendance, evaluation-submission (act and
version only, never scores), results-publication and appeal-ruling
records. Idempotent retries and no-op resubmissions write no
duplicate audit records.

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
- Section 4: `GET /api/participant/registrations` adds the grouped
  `schedule`, categories, queue positions and PKT session times (all
  original fields preserved); cancelled-event entries are grouped as
  `cancelled`/`other` and no longer consume the 5-entry allowance;
  invitation/leave/transfer paths reject cancelled competitions.
  Multi-recipient notifications inside transactions (team submission,
  promotion, team withdrawal, captain transfer, cancellation, payments)
  now insert with `ordered: true` — under Mongoose 9 they previously
  failed whenever more than one document was created, which broke every
  team submission with two or more members.
- Section 5: payment errors add stable `code` values and use `403`/`404`/
  `409` where the old endpoints returned `400` for everything (messages
  preserved); identical payment/verify/reject retries return the recorded
  outcome instead of an error; verification requires the exact outstanding
  balance (the old partial-payment path is removed); participant invoice
  responses add the composed `statement` and payment/refund history;
  `GET /api/admin/payments` history/search is additive and the pending
  queue endpoint is preserved.
- Section 6: attendance open/save/finalize retries are idempotent
  instead of errors; Present requires reconciled fully-settled status
  (verified payments must cover the charge, not invoice status alone);
  attendance DTOs expose qualification/exclusion and settlement detail;
  participants can read their own attendance outcome; admin event
  deletion and entry withdrawal are blocked once attendance has opened.
  Existing attendance routes and response fields are preserved.
- Section 7: withdrawal/refund/cancellation retries are idempotent
  instead of errors or duplicate effects; refund transaction IDs cannot
  collide with payment references; admin event deletion is restricted
  to history-free drafts (published events are cancelled, preserving
  records); organizer/judge cancellation notifications and participant
  notifications UI, admin cancel/refund UI and withdrawal refund
  previews/results are additive. Existing routes and response fields
  are preserved. Defense-in-depth: even in legacy/inconsistent state
  (cancelled event with an unvoided invoice), new payment
  submission/verification/rejection returns `409 EVENT_CANCELLED`,
  mismatched payment/invoice/entry records return
  `409 PAYMENT_RECORD_MISMATCH`, attendance updates on a cancelled
  event return `409`, and the pending-payment queue lists only
  actionable submissions (admin payments carry `canReview` /
  `reviewBlockedReason`). Cancellation also voids pending payments
  that point at the event even if their invoice reference is
  mismatched. Recorded outcomes (identical submission retry,
  verified/rejected replay) still return the original result.
- Section 3: cancelled events cannot be scheduled/published/unpublished;
  scheduling is frozen once attendance opens; identical schedule
  resubmission is a no-op instead of a version bump plus duplicate
  notifications; festival dates lock after publication/allocation;
  invalid event ids return `400` instead of `500`. Existing scheduling
  routes, fields and the draft-allocation workflow are preserved.
- Post-Section 12 hardening: organizer event update is version-guarded
  (`eventVersion` / required `expectedEventVersion`, `409
  STALE_EVENT_VERSION` with `currentEvent`, identical retries return
  `unchanged: true`, capacity cannot drop below the confirmed count,
  and edits lock after attendance opens or results are published);
  `expectedAttendanceVersion` (attendance save and finalize) and
  `expectedEvaluationVersion` (evaluation draft and submit) are now
  required rather than optional. Internally the backend has a single
  entry point, `Backend/server.js` (the former `app.js` was merged
  into it), and the assessment-account seed script was removed —
  assessment accounts are created manually and their credentials are
  shared only through the private submission. No route, service
  export or response field was removed by these changes.
- Section 11: financial reports, entry/reference history lookup and
  audit tracing are additive admin endpoints and pages; statement
  refund paid/due figures are recomputed from installment records so
  participant and admin statements reconcile even if stored totals
  drift; publish/unpublish with an invalid event id returns `400`
  instead of `500`. Existing routes and response fields are preserved.

## Section 12 — Reliability, security and deployment

### Health and errors

- `GET /` and `GET /api/health` (public) return `success`, `status`,
  `message`, `commit` (deployment commit id when the platform exposes
  it, otherwise `null`), `database` (`connected` / `not-connected`)
  and `timestamp`. No environment values are reported.
- Unknown routes return JSON `404` with code `NOT_FOUND`. Malformed
  JSON returns `400 INVALID_JSON`, bodies over 100 KB return
  `413 PAYLOAD_TOO_LARGE`, disallowed CORS origins return
  `403 CORS_NOT_ALLOWED`, and unexpected failures return a sanitized
  `500 INTERNAL_ERROR` with no stack trace or internal message.
- Auth, payment-submission and appeal-submission endpoints are rate
  limited per identity/IP and return `429 RATE_LIMITED` with a
  `Retry-After` header when exceeded. Counting is in-memory and
  per-instance: counters reset when an instance restarts and are not
  shared between instances, so with several instances running the
  effective limit is per instance. Deployment is handled by the user
  outside this repository's documentation.
- Protected routes require `Authorization: Bearer <JWT>`; the server
  reloads the user record on every request and enforces the role in
  the route inventory below. Ownership/roster/assignment checks are
  enforced inside controllers as documented per section.

### Backend entry point and assessment accounts

The backend has one entry point: `Backend/server.js` (started with
`npm start` in `Backend/`); the former `app.js` was merged into it, so
there is no separate app module to import or deploy. There is no
assessment-account seed script in the repository: assessment accounts
are created manually in the deployed system, and their credentials
are shared only through the private submission, never committed.
Deployment itself (hosting, environment variables, redeploys) is
handled by the user and is not documented here.

### Idempotency and stale-version matrix

Identical retries after a lost response return the recorded outcome
(usually `200` with `idempotentReplay: true`, or the documented
`alreadyOpened` / `alreadyFinalized` / `unchanged` flags) and never
repeat financial, allocation, audit or notification effects.
Reusing an identifier for a different operation is rejected.

| Operation | Identical retry | Different/conflicting reuse | Stale-version guard |
| --- | --- | --- | --- |
| Workshop registration | Returns existing Waiting/Confirmed registration | Team entry in same event rejected | Festival/event transaction locks |
| Team entry submission | Returns existing Waiting/Confirmed submission | Withdrawn/expired team cannot resubmit | Festival/event transaction locks |
| Event publish / unpublish | Returns current event, no duplicate audit | Cancelled/attendance-open guards still apply | State check under ownership |
| Event update | Identical values return `unchanged: true`, no version bump/audit | Capacity below confirmed count rejected; edits locked after attendance opens / results published; cancelled `409 EVENT_CANCELLED` | `expectedEventVersion` sent by the client, stale `409 STALE_EVENT_VERSION` + `currentEvent` |
| Scheduling / move | Identical allocation is a no-op, no version bump/notifications | Conflicts return affected records, original intact | `expectedScheduleVersion`, `409` + `currentSchedule` |
| Venue create | Same code/name/capacity returns existing venue | Same code, different details `409 VENUE_CODE_TAKEN` | Unique code index |
| Venue update | Identical update is unaudited no-change | Capacity below allocations `409` with affected events | Festival schedule lock |
| Venue delete | Repeat delete `404` (resource gone, no repeat effect) | Allocated venue `409` | Festival schedule lock |
| Festival clock advance | Same target time replays with zero processing | Moving backwards `400` | Festival transaction lock |
| Payment submission | Same invoice/reference/amount replays recorded payment | Reference reuse `409`; one pending per entry | Invoice/payment unique indexes + lock |
| Payment verify / reject | Same decision replays recorded outcome | Opposite decision `409` | Payment state + exact balance |
| Withdrawal (participant/organizer) | Replays recorded withdrawal/refund outcome | Different organizer reason / other withdrawal type `409` | Entry state + transaction lock |
| Event cancellation | Replays existing cancellation record | Cancelled event cannot reopen through any route | Attendance-open guard + lock |
| Refund installment | Same transaction ID/invoice/amount replays installment | Same ID for different operation, or colliding with a payment reference, `409 TRANSACTION_ID_REUSED` | Per-invoice cap under lock |
| Attendance open / save / finalize | `alreadyOpened` / unchanged save / `alreadyFinalized` replay | Conflicting post-final change `409` | Required `expectedAttendanceVersion` on save/finalize, stale `409` + current attendance |
| Evaluation draft / submit | Identical draft/submission replays, one version | Locked after publication; assignment fixed after first submission | Required `expectedEvaluationVersion` on draft/submit, stale `409 STALE_EVALUATION_VERSION` + current evaluation |
| Results publication | Replays existing publication version | Missing evaluations / no qualified team `409` with blockers | Immutable versioned records |
| Appeal submission | Identical appeal replays | Second appeal/criterion for team rejected | Unique event+registration index |
| Appeal ruling | Identical ruling replays, one republication | Different ruling `409`; superseded ranking `409 SUPERSEDED_RANKING` | `expectedResultVersion` fresh-review check |

Simultaneous operations are serialized with MongoDB transactions and
festival/event locks where capacity, allowance, balances, refunds,
allocations or rankings are at stake; unique indexes backstop venue
codes, invoice-per-entry, payment references, one pending payment,
refund transaction IDs, notification keys, result versions and
one-appeal-per-team.

### Complete route inventory

Every mounted operation, with the role enforced by the router.
Request/response details for festival operations are documented in
the sections above; auth, profile, team/invitation, organizer event
CRUD and admin user/festival operations follow the same JSON
conventions (`success`, `message`, resource fields, stable `code`
values on newer errors).

| Method | Path | Role |
| --- | --- | --- |
| GET | `/` | Public |
| GET | `/api/health` | Public |
| POST | `/api/auth/register` | Public |
| POST | `/api/auth/login` | Public |
| POST | `/api/organizer/events` | Organizer |
| GET | `/api/organizer/events` | Organizer |
| PUT | `/api/organizer/events/:id` | Organizer |
| PUT | `/api/organizer/events/:id/publish` | Organizer |
| PUT | `/api/organizer/events/:id/unpublish` | Organizer |
| GET | `/api/organizer/events/scheduling-options` | Organizer |
| PUT | `/api/organizer/events/:id/schedule` | Organizer |
| GET | `/api/organizer/events/:id/schedule` | Organizer |
| POST | `/api/organizer/events/:id/attendance/open` | Organizer |
| GET | `/api/organizer/events/:id/attendance` | Organizer |
| PUT | `/api/organizer/events/:id/attendance` | Organizer |
| PUT | `/api/organizer/events/:id/attendance/finalize` | Organizer |
| GET | `/api/organizer/events/:id/evaluation-progress` | Organizer |
| POST | `/api/organizer/events/:id/results/publish` | Organizer |
| GET | `/api/organizer/events/:id/results` | Organizer |
| GET | `/api/organizer/events/:id/entries` | Organizer |
| GET | `/api/organizer/events/:id/waiting-list` | Organizer |
| PUT | `/api/organizer/events/:id/entries/:registrationId/withdraw` | Organizer |
| GET | `/api/festival/config` | Admin |
| PUT | `/api/festival/config` | Admin |
| GET | `/api/festival/clock` | Admin |
| PUT | `/api/festival/clock/advance` | Admin |
| GET | `/api/admin/dashboard` | Admin |
| GET | `/api/admin/events` | Admin |
| DELETE | `/api/admin/events/:id` | Admin |
| POST | `/api/admin/events/:id/cancel` | Admin |
| POST | `/api/admin/venues` | Admin |
| GET | `/api/admin/venues` | Admin |
| PUT | `/api/admin/venues/:id` | Admin |
| DELETE | `/api/admin/venues/:id` | Admin |
| POST | `/api/admin/users` | Admin |
| GET | `/api/admin/users` | Admin |
| GET | `/api/admin/users/search` | Admin |
| GET | `/api/admin/users/filter` | Admin |
| GET | `/api/admin/payments` | Admin |
| GET | `/api/admin/payments/pending` | Admin |
| PUT | `/api/admin/payments/:paymentId/verify` | Admin |
| PUT | `/api/admin/payments/:paymentId/reject` | Admin |
| GET | `/api/admin/refunds` | Admin |
| POST | `/api/admin/invoices/:invoiceId/refunds` | Admin |
| GET | `/api/admin/festival-clock` | Admin |
| PUT | `/api/admin/festival-clock` | Admin |
| GET | `/api/admin/appeals` | Admin |
| GET | `/api/admin/appeals/:appealId` | Admin |
| PUT | `/api/admin/appeals/:appealId/rule` | Admin |
| GET | `/api/admin/reports/financial` | Admin |
| GET | `/api/admin/reports/history` | Admin |
| GET | `/api/admin/reports/history/entry/:entryId` | Admin |
| GET | `/api/admin/reports/history/reference/:reference` | Admin |
| GET | `/api/admin/audit` | Admin |
| GET | `/api/events/home` | Public (optional auth on list/details) |
| GET | `/api/events/venues` | Public (optional auth on list/details) |
| GET | `/api/events` | Public (optional auth on list/details) |
| GET | `/api/events/results/competitions` | Public (optional auth on list/details) |
| GET | `/api/events/:id/results` | Public (optional auth on list/details) |
| GET | `/api/events/:id/cancellation` | Public (optional auth on list/details) |
| GET | `/api/events/:id` | Public (optional auth on list/details) |
| GET | `/api/participant/profile` | Participant |
| PUT | `/api/participant/profile` | Participant |
| POST | `/api/participant/registrations` | Participant |
| GET | `/api/participant/registrations` | Participant |
| GET | `/api/participant/attendance` | Participant |
| GET | `/api/participant/registrations/:registrationId/attendance` | Participant |
| GET | `/api/participant/invoices` | Participant |
| GET | `/api/participant/invoices/:invoiceId` | Participant |
| POST | `/api/participant/invoices/:invoiceId/payments` | Participant |
| POST | `/api/participant/teams` | Participant |
| GET | `/api/participant/teams` | Participant |
| POST | `/api/participant/teams/:teamId/invitations` | Participant |
| POST | `/api/participant/teams/:teamId/submit` | Participant |
| POST | `/api/participant/teams/:teamId/leave` | Participant |
| PUT | `/api/participant/teams/:teamId/transfer-captain` | Participant |
| GET | `/api/participant/invitations` | Participant |
| PUT | `/api/participant/invitations/:invitationId/respond` | Participant |
| PUT | `/api/participant/invitations/:invitationId/revoke` | Participant |
| PUT | `/api/participant/registrations/:registrationId/withdraw` | Participant |
| GET | `/api/participant/results` | Participant |
| GET | `/api/participant/registrations/:registrationId/result` | Participant |
| POST | `/api/participant/registrations/:registrationId/appeal` | Participant |
| GET | `/api/participant/appeals` | Participant |
| GET | `/api/participant/registrations/:registrationId/appeal` | Participant |
| GET | `/api/participant/notifications` | Participant |
| PUT | `/api/participant/notifications/:notificationId/read` | Participant |
| GET | `/api/public/festival` | Public |
| GET | `/api/judge/profile` | Judge |
| GET | `/api/judge/competitions` | Judge |
| GET | `/api/judge/competitions/:eventId` | Judge |
| GET | `/api/judge/competitions/:eventId/teams/:registrationId/evaluation` | Judge |
| PUT | `/api/judge/competitions/:eventId/teams/:registrationId/draft` | Judge |
| POST | `/api/judge/competitions/:eventId/teams/:registrationId/submit` | Judge |

Deployment and environment variables are handled by the user outside
this repository's documentation. Assessment accounts are created
manually (there is no seed script) and their credentials, like the
rest of the private submission, are shared privately — never
committed to the repository.
