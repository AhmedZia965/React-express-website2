
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import { useAuth } from '../../Context/AuthContext';
import { Link } from 'react-router-dom';
import {
    registerForEvent,
    formatRegistrationError,
    extractServerMessage
} from '../../Services/ParticipantApi/participantService';

import './WorkshopRegistration.css';

const registrationSchema = z.object({
    confirmRegistration: z.boolean().refine(
        (value) => value === true,
        'Please confirm that you want to register for this workshop.'
    )
});

function WorkshopRegistration({ event, onRegistrationSuccess }) {

    const { user, isAuthenticated, role } = useAuth();

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [message, setMessage] = useState('');
    const [messageType, setMessageType] = useState('');

    const {
        register,
        handleSubmit,
        formState: { errors }
    } = useForm({
        resolver: zodResolver(registrationSchema),
        defaultValues: {
            confirmRegistration: false
        }
    });

    const onSubmit = async () => {

        try {
            setIsSubmitting(true);
            setMessage('');
            setMessageType('');

            const response = await registerForEvent({
                eventId: event._id || event.id
            });

            if (!response.success) {
                setMessage(formatRegistrationError(
                    response,
                    'Unable to complete registration.'
                ));
                setMessageType('error');
                return;
            }

            const registration = response.registration || {};
            const status = registration.status;
            const serverMessage = extractServerMessage(response, '');
            const queuePosition =
                registration.queuePosition ??
                registration.waitingPosition ??
                response.queuePosition;

            if (status === 'Waiting') {
                setMessage(
                    'Waiting list — not confirmed yet. ' +
                    (serverMessage ||
                        'This workshop could not confirm a place for ' +
                        'you, so you have been added to its waiting list.') +
                    (queuePosition !== null &&
                    queuePosition !== undefined
                        ? ` Your queue position is #${queuePosition}.`
                        : '')
                );
                setMessageType('waiting');
            } else if (status === 'Confirmed') {
                setMessage(
                    'Confirmed — your workshop registration is confirmed. ' +
                    serverMessage
                );
                setMessageType('success');
            } else {
                setMessage(
                    serverMessage ||
                    `Registration submitted with status: ${status || 'unknown'}.`
                );
                setMessageType('success');
            }

            if (onRegistrationSuccess) {
                onRegistrationSuccess(response.registration);
            }

        } catch (error) {
            setMessage(formatRegistrationError(
                error,
                'Unable to register for this workshop. Please try again.'
            ));

            setMessageType('error');

        } finally {
            setIsSubmitting(false);
        }
    };

    if (!event || event.format !== 'Workshop') {
        return null;
    }

    if (!isAuthenticated || role !== 'Participant') {
        return (
            <section className="workshop-registration">
                <h2>Workshop Registration</h2>

                <p>
                    Please log in with a participant account to register
                    for this workshop.
                </p>
            </section>
        );
    }

    const myStatus = event.myStatus && typeof event.myStatus === 'object'
        ? event.myStatus.status
        : event.myStatus;

    const myQueuePosition = event.myStatus &&
        typeof event.myStatus === 'object'
        ? event.myStatus.queuePosition ?? event.myStatus.waitingPosition
        : null;

    const registrationClosed =
        event.isCancelled ||
        (event.state && event.state !== 'Open');

    const alreadyRegistered =
        myStatus === 'Confirmed' || myStatus === 'Waiting';

    return (
        <section className="workshop-registration">

            <div className="workshop-registration-header">
                <span>WORKSHOP ENTRY</span>
                <h2>Register for this Workshop</h2>

                <p>
                    You are registering as an individual participant.
                </p>
            </div>

            <div className="workshop-registration-information">

                <div>
                    <span>Participant</span>
                    <strong>
                        {user?.name || user?.fullName || 'Participant'}
                    </strong>
                </div>

                <div>
                    <span>Workshop</span>
                    <strong>{event.title}</strong>
                </div>

                <div>
                    <span>Event Code</span>
                    <strong>{event.code}</strong>
                </div>

                <div>
                    <span>Registration Fee</span>
                    <strong>
                        {event.fee === 0 ? 'Free' : `PKR ${event.fee}`}
                    </strong>
                </div>

                <div>
                    <span>Capacity</span>
                    <strong>{event.capacity} participants</strong>
                </div>

                <div>
                    <span>Available Vacancies</span>
                    <strong>{event.vacancies ?? 'Not available'}</strong>
                </div>

                <div>
                    <span>Waiting List</span>
                    <strong>{event.queueSize ?? 'Not available'}</strong>
                </div>

                <div>
                    <span>My Registration Status</span>
                    <strong>{myStatus || 'Not registered'}</strong>
                </div>

            </div>

            {event.isCancelled ? (
                <div className="workshop-registration-message error">
                    Event cancelled: this workshop has been cancelled and
                    registration is no longer available.
                </div>
            ) : registrationClosed ? (
                <div className="workshop-registration-message error">
                    Registration closed: registration for this workshop is
                    currently {event.state || 'closed'}, so new entries
                    cannot be accepted.
                </div>
            ) : myStatus === 'Waiting' ? (
                <div className="workshop-registration-message waiting">
                    Waiting list — not confirmed yet. You are already on
                    this workshop&apos;s waiting list
                    {myQueuePosition !== null &&
                    myQueuePosition !== undefined
                        ? ` at queue position #${myQueuePosition}`
                        : ''}
                    .{' '}
                    <Link to="/participant/schedule">View My Schedule</Link>
                </div>
            ) : myStatus === 'Confirmed' ? (
                <div className="workshop-registration-message success">
                    Confirmed — you already have a confirmed place in this
                    workshop.{' '}
                    <Link to="/participant/schedule">View My Schedule</Link>
                </div>
            ) : null}

            <form onSubmit={handleSubmit(onSubmit)}>

                <label className="workshop-registration-confirmation">

                    <input
                        type="checkbox"
                        {...register('confirmRegistration')}
                    />

                    <span>
                        I confirm that I want to register for this workshop.
                    </span>

                </label>

                {errors.confirmRegistration && (
                    <p className="workshop-registration-error">
                        {errors.confirmRegistration.message}
                    </p>
                )}

                {message && (
                    <div
                        className={`workshop-registration-message ${messageType}`}
                        role={messageType === 'error' ? 'alert' : 'status'}
                    >
                        {message}
                        {(messageType === 'success' ||
                            messageType === 'waiting') && (
                            <>
                                {' '}
                                <Link to="/participant/schedule">
                                    View My Schedule
                                </Link>
                            </>
                        )}
                    </div>
                )}

                <button
                    type="submit"
                    disabled={isSubmitting || registrationClosed || alreadyRegistered}
                    className="workshop-registration-button"
                >
                    {isSubmitting
                        ? 'Submitting...'
                        : 'Register for Workshop'}
                </button>

            </form>

        </section>
    );
}

export default WorkshopRegistration;
