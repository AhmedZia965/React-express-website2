
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

import { useAuth } from '../../Context/AuthContext';
import { registerForEvent } from '../../Services/ParticipantApi/participantService';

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

            console.log('Workshop event:', event);
            console.log('Workshop event ID:', event?._id);

            const response = await registerForEvent({
                eventId: event._id
            });

            if (!response.success) {
                setMessage(
                    response.message || 'Unable to complete registration.'
                );
                setMessageType('error');
                return;
            }

            const status = response.registration?.status;

            setMessage(
                status === 'Confirmed'
                    ? 'Your workshop registration has been confirmed successfully.'
                    : 'The workshop is full. You have been added to its waiting list.'
            );

            setMessageType('success');

            if (onRegistrationSuccess) {
                onRegistrationSuccess(response.registration);
            }

        } catch (error) {
            setMessage(
                error.response?.data?.message ||
                'Unable to register for this workshop. Please try again.'
            );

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
                    <div className={`workshop-registration-message ${messageType}`}>
                        {message}
                    </div>
                )}

                <button
                    type="submit"
                    disabled={isSubmitting}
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
