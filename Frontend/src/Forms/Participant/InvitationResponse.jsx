
import { useState, useEffect, useCallback } from 'react';

import Navbar from '../LandingPage/Navbar';
import Footer from '../LandingPage/Footer';

import { useAuth } from '../../Context/AuthContext';

import {
    getMyInvitations,
    respondToInvitation
} from '../../Services/ParticipantApi/participantService';

import './InvitationResponse.css';

function InvitationResponse() {

    const { isAuthenticated, role } = useAuth();

    const [invitations, setInvitations] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [processingId, setProcessingId] = useState(null);
    const [message, setMessage] = useState('');
    const [messageType, setMessageType] = useState('');

    const fetchInvitations = useCallback(async () => {
        try {
            setIsLoading(true);

            const response = await getMyInvitations();

            if (!response.success) {
                throw new Error(
                    response.message || 'Failed to load invitations.'
                );
            }

            setInvitations(response.invitations || []);

        } catch (error) {
            setMessage(
                error.response?.data?.message ||
                error.message ||
                'Unable to load invitations.'
            );

            setMessageType('error');

        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        if (isAuthenticated && role === 'Participant') {
            fetchInvitations();
        }
    }, [isAuthenticated, role, fetchInvitations]);

    const handleResponse = async (invitationId, action) => {
        try {
            setProcessingId(invitationId);
            setMessage('');
            setMessageType('');

            const response = await respondToInvitation(
                invitationId,
                { action }
            );

            if (!response.success) {
                throw new Error(
                    response.message || 'Unable to process invitation.'
                );
            }

            setMessage(
                response.message ||
                `Invitation ${action.toLowerCase()}ed successfully.`
            );

            setMessageType('success');

            await fetchInvitations();

        } catch (error) {
            setMessage(
                error.response?.data?.message ||
                error.message ||
                'Unable to process invitation.'
            );

            setMessageType('error');

            await fetchInvitations();

        } finally {
            setProcessingId(null);
        }
    };

    const formatDate = (date) => {
        if (!date) {
            return 'Not available';
        }

        return new Date(date).toLocaleString('en-PK', {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: 'Asia/Karachi'
        });
    };

    const getStatusClass = (status) => {
        switch (status) {
            case 'Pending':
                return 'pending';

            case 'Accepted':
                return 'accepted';

            case 'Declined':
                return 'declined';

            case 'Revoked':
                return 'revoked';

            case 'Expired':
                return 'expired';

            default:
                return 'default';
        }
    };

    const isInvitationActionAllowed = (invitation) => {
        return (
            invitation.status === 'Pending' &&
            invitation.team?.status === 'Draft' &&
            invitation.event?.isPublished !== false
        );
    };

    if (!isAuthenticated || role !== 'Participant') {
        return (
            <>
                <Navbar />

                <main className="invitation-response-page">
                    <section className="invitation-response-container">
                        <h1>Participant Access Required</h1>

                        <p>
                            Please log in with a participant account to
                            view and respond to team invitations.
                        </p>
                    </section>
                </main>

                <Footer />
            </>
        );
    }

    return (
        <>
            <Navbar />

            <main className="invitation-response-page">

                <section className="invitation-response-container">

                    <div className="invitation-response-header">
                        <span>TEAM MANAGEMENT</span>

                        <h1>Team Invitations</h1>

                        <p>
                            Review invitations sent to you by other
                            participants and respond to pending requests.
                        </p>
                    </div>

                    {message && (
                        <div
                            className={`invitation-response-message ${messageType}`}
                        >
                            {message}
                        </div>
                    )}

                    {isLoading ? (
                        <div className="invitation-response-empty">
                            Loading invitations...
                        </div>
                    ) : invitations.length === 0 ? (
                        <div className="invitation-response-empty">
                            <h3>No Invitations Found</h3>

                            <p>
                                You haven't received any team invitations yet.
                            </p>
                        </div>
                    ) : (
                        <div className="invitation-response-list">

                            {invitations.map(invitation => {

                                const canRespond =
                                    isInvitationActionAllowed(invitation);

                                return (
                                    <article
                                        className="invitation-response-card"
                                        key={invitation._id}
                                    >

                                        <div className="invitation-response-card-top">

                                            <div>
                                                <span className="invitation-response-code">
                                                    {invitation.eventCode ||
                                                        invitation.event?.code ||
                                                        'Competition'}
                                                </span>

                                                <h3>
                                                    {invitation.teamName ||
                                                        invitation.team?.teamName ||
                                                        'Team Invitation'}
                                                </h3>
                                            </div>

                                            <span
                                                className={`invitation-response-status ${getStatusClass(invitation.status)}`}
                                            >
                                                {invitation.status}
                                            </span>

                                        </div>

                                        <div className="invitation-response-details">

                                            <p>
                                                <strong>Competition:</strong>{' '}
                                                {invitation.event?.title ||
                                                    invitation.event?.code ||
                                                    'Not available'}
                                            </p>

                                            <p>
                                                <strong>Invited By:</strong>{' '}
                                                {invitation.sender?.name ||
                                                    'Unknown participant'}
                                            </p>

                                            <p>
                                                <strong>Sender Email:</strong>{' '}
                                                {invitation.sender?.email ||
                                                    'Not available'}
                                            </p>

                                            <p>
                                                <strong>Sent:</strong>{' '}
                                                {formatDate(invitation.sentAt)}
                                            </p>

                                            {invitation.respondedAt && (
                                                <p>
                                                    <strong>Responded:</strong>{' '}
                                                    {formatDate(invitation.respondedAt)}
                                                </p>
                                            )}

                                            {invitation.expiredAt && (
                                                <p>
                                                    <strong>Expired:</strong>{' '}
                                                    {formatDate(invitation.expiredAt)}
                                                </p>
                                            )}

                                        </div>

                                        {invitation.status === 'Pending' && (
                                            <div className="invitation-response-actions">

                                                {canRespond ? (
                                                    <>
                                                        <button
                                                            type="button"
                                                            className="invitation-accept-button"
                                                            disabled={processingId !== null}
                                                            onClick={() =>
                                                                handleResponse(
                                                                    invitation._id,
                                                                    'Accept'
                                                                )
                                                            }
                                                        >
                                                            {processingId === invitation._id
                                                                ? 'Processing...'
                                                                : 'Accept Invitation'}
                                                        </button>

                                                        <button
                                                            type="button"
                                                            className="invitation-decline-button"
                                                            disabled={processingId !== null}
                                                            onClick={() =>
                                                                handleResponse(
                                                                    invitation._id,
                                                                    'Decline'
                                                                )
                                                            }
                                                        >
                                                            Decline
                                                        </button>
                                                    </>
                                                ) : (
                                                    <p className="invitation-response-note">
                                                        This invitation can no
                                                        longer be accepted or
                                                        declined. Refresh the
                                                        invitation status.
                                                    </p>
                                                )}

                                            </div>
                                        )}

                                    </article>
                                );
                            })}

                        </div>
                    )}

                    <button
                        type="button"
                        className="invitation-refresh-button"
                        onClick={fetchInvitations}
                        disabled={isLoading || processingId !== null}
                    >
                        Refresh Invitations
                    </button>

                </section>

            </main>

            <Footer />
        </>
    );
}

export default InvitationResponse;
