import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

const app = createApp();

async function registerUser({ name, email, username, currency = 'INR' }) {
  const res = await request(app).post('/api/v1/auth/register').send({
    name,
    email,
    username,
    password: 'Password123!',
    currency,
  });
  return {
    token: res.body.data.accessToken,
    user: res.body.data.user,
  };
}

describe('Multi-User Trip Discovery & Join Request API', () => {
  it('supports publishing trips, public discovery, invite-link preview, owner-only approval, capacity limits, code rotation, and leaving', async () => {
    const owner = await registerUser({
      name: 'Trip Owner',
      email: 'trip-owner@example.com',
      username: 'trip_owner',
    });
    const bob = await registerUser({
      name: 'Bob Applicant',
      email: 'trip-bob@example.com',
      username: 'trip_bob',
    });
    const carol = await registerUser({
      name: 'Carol Applicant',
      email: 'trip-carol@example.com',
      username: 'trip_carol',
    });

    // 1. Owner creates one private trip and one public trip with maxMembers = 2
    const privateRes = await request(app)
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        kind: 'trip',
        name: 'Secret Family Trip',
        destination: 'Mysore',
      });
    expect(privateRes.status).toBe(201);
    expect(privateRes.body.data.group.visibility).toBe('private');
    expect(privateRes.body.data.group.joinPolicy).toBe('invite_only');

    const publicRes = await request(app)
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        kind: 'trip',
        name: 'Ladakh Bike Ride',
        destination: 'Leh',
        visibility: 'public',
        maxMembers: 2,
      });
    expect(publicRes.status).toBe(201);
    const trip = publicRes.body.data.group;
    expect(trip.visibility).toBe('public');
    expect(trip.joinPolicy).toBe('approval_required');
    expect(trip.inviteCode).toMatch(/^TRP-/);
    expect(trip.inviteCodeEnabled).toBe(true);

    // 2. Bob discovers only public trip, never private trip
    const discoverRes = await request(app)
      .get('/api/v1/trips/discover?q=Ladakh')
      .set('Authorization', `Bearer ${bob.token}`);
    expect(discoverRes.status).toBe(200);
    expect(discoverRes.body.data.trips).toHaveLength(1);
    expect(discoverRes.body.data.trips[0].id).toBe(trip.id);
    expect(discoverRes.body.data.trips[0].spotsLeft).toBe(1);

    // Non-members cannot view full group details yet
    const blockedRead = await request(app)
      .get(`/api/v1/groups/${trip.id}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(blockedRead.status).toBe(404);

    // 3. Bob previews invite code & sends join request
    const previewRes = await request(app)
      .get(`/api/v1/trips/join/${trip.inviteCode}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.trip.name).toBe('Ladakh Bike Ride');

    const reqRes = await request(app)
      .post(`/api/v1/trips/join/${trip.inviteCode}`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ note: 'Riding my Himalayan!' });
    expect(reqRes.status).toBe(201);
    expect(reqRes.body.data.joined).toBe(false);
    const reqId = reqRes.body.data.request.id;

    // Duplicate concurrent pending request is blocked
    const dupReq = await request(app)
      .post(`/api/v1/groups/${trip.id}/join-requests`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ note: 'Duplicate' });
    expect(dupReq.status).toBe(409);

    // Bob sees outgoing request in my-requests
    const myReqs = await request(app)
      .get('/api/v1/trips/my-requests')
      .set('Authorization', `Bearer ${bob.token}`);
    expect(myReqs.status).toBe(200);
    expect(myReqs.body.data.requests).toHaveLength(1);
    expect(myReqs.body.data.requests[0].status).toBe('pending');

    // 4. Owner lists & approves Bob's request
    const queueRes = await request(app)
      .get(`/api/v1/groups/${trip.id}/join-requests?status=pending`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.data.requests).toHaveLength(1);

    const approveRes = await request(app)
      .post(`/api/v1/groups/${trip.id}/join-requests/${reqId}/review`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ decision: 'approve' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.request.status).toBe('approved');

    // Bob now has access & myRole is 'member', NOT 'owner'
    const bobDetails = await request(app)
      .get(`/api/v1/groups/${trip.id}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(bobDetails.status).toBe(200);
    expect(bobDetails.body.data.myRole).toBe('member');

    // Non-owner Bob is forbidden from viewing join requests or changing settings
    const bobQueueAttempt = await request(app)
      .get(`/api/v1/groups/${trip.id}/join-requests`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(bobQueueAttempt.status).toBe(403);

    // 5. Carol tries to join when maxMembers (2) is reached -> rejected cleanly with 409
    const carolFullRes = await request(app)
      .post(`/api/v1/groups/${trip.id}/join-requests`)
      .set('Authorization', `Bearer ${carol.token}`)
      .send({ note: 'Any spot?' });
    expect(carolFullRes.status).toBe(409);

    // 6. Owner cannot leave their own trip; Bob (settled balance = 0) can leave, freeing a spot
    const ownerLeave = await request(app)
      .post(`/api/v1/groups/${trip.id}/leave`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({});
    expect(ownerLeave.status).toBe(400);

    const bobLeave = await request(app)
      .post(`/api/v1/groups/${trip.id}/leave`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({});
    expect(bobLeave.status).toBe(200);

    // Carol can now submit request since spot freed up!
    const carolReq = await request(app)
      .post(`/api/v1/groups/${trip.id}/join-requests`)
      .set('Authorization', `Bearer ${carol.token}`)
      .send({ note: 'Joining now!' });
    expect(carolReq.status).toBe(201);

    // 7. Rotate invite code invalidates the old code
    const oldCode = trip.inviteCode;
    const rotateRes = await request(app)
      .post(`/api/v1/groups/${trip.id}/invite-code/rotate`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({});
    expect(rotateRes.status).toBe(200);
    const newCode = rotateRes.body.data.group.inviteCode;
    expect(newCode).not.toBe(oldCode);

    const oldLookup = await request(app)
      .get(`/api/v1/trips/join/${oldCode}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(oldLookup.status).toBe(404);
  });

  it('enforces rejection cooldown, request withdrawal, and blocking', async () => {
    const owner = await registerUser({
      name: 'Host Two',
      email: 'host-two@example.com',
      username: 'host_two',
    });
    const dave = await registerUser({
      name: 'Dave',
      email: 'dave-req@example.com',
      username: 'dave_req',
    });
    const eve = await registerUser({
      name: 'Eve',
      email: 'eve-req@example.com',
      username: 'eve_req',
    });

    const tripRes = await request(app)
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        kind: 'trip',
        name: 'Spiti Valley',
        visibility: 'public',
      });
    const tripId = tripRes.body.data.group.id;

    // Dave withdraws a pending request
    const daveReq = await request(app)
      .post(`/api/v1/groups/${tripId}/join-requests`)
      .set('Authorization', `Bearer ${dave.token}`)
      .send({ note: 'Hi' });
    expect(daveReq.status).toBe(201);

    const withdrawRes = await request(app)
      .post(`/api/v1/groups/${tripId}/join-requests/${daveReq.body.data.request.id}/withdraw`)
      .set('Authorization', `Bearer ${dave.token}`)
      .send({});
    expect(withdrawRes.status).toBe(200);
    expect(withdrawRes.body.data.request.status).toBe('withdrawn');

    // Eve gets rejected and hits cooldown on retry
    const eveReq = await request(app)
      .post(`/api/v1/groups/${tripId}/join-requests`)
      .set('Authorization', `Bearer ${eve.token}`)
      .send({ note: 'Me too' });
    const rejectRes = await request(app)
      .post(`/api/v1/groups/${tripId}/join-requests/${eveReq.body.data.request.id}/review`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ decision: 'reject', reason: 'Dates conflict' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.request.status).toBe('rejected');

    const retryTooSoon = await request(app)
      .post(`/api/v1/groups/${tripId}/join-requests`)
      .set('Authorization', `Bearer ${eve.token}`)
      .send({});
    expect(retryTooSoon.status).toBe(400);

    // Owner enables link_only + auto_approve_link -> direct link join succeeds immediately
    const linkTripRes = await request(app)
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        kind: 'trip',
        name: 'Quick Weekend Hop',
        visibility: 'link_only',
        joinPolicy: 'auto_approve_link',
      });
    expect(linkTripRes.status).toBe(201);
    const linkTrip = linkTripRes.body.data.group;

    const autoJoinRes = await request(app)
      .post(`/api/v1/trips/join/${linkTrip.inviteCode}`)
      .set('Authorization', `Bearer ${eve.token}`)
      .send({});
    expect(autoJoinRes.status).toBe(200);
    expect(autoJoinRes.body.data.joined).toBe(true);

    // Add an unsettled expense where owner paid and Eve owes half -> Eve cannot leave until settled
    const expRes = await request(app)
      .post(`/api/v1/groups/${linkTrip.id}/expenses`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        title: 'Cab Booking',
        totalAmountCents: 2000,
        paidByMemberKey: `u:${owner.user.id}`,
        splitMethod: 'equal',
        participants: [{ memberKey: `u:${owner.user.id}` }, { memberKey: `u:${eve.user.id}` }],
      });
    expect(expRes.status).toBe(201);

    const unsettledLeave = await request(app)
      .post(`/api/v1/groups/${linkTrip.id}/leave`)
      .set('Authorization', `Bearer ${eve.token}`)
      .send({});
    expect(unsettledLeave.status).toBe(409);

    // Dave requests again and gets blocked -> preview/request forbidden
    const daveReq2 = await request(app)
      .post(`/api/v1/groups/${tripId}/join-requests`)
      .set('Authorization', `Bearer ${dave.token}`)
      .send({});
    const blockRes = await request(app)
      .post(`/api/v1/groups/${tripId}/join-requests/${daveReq2.body.data.request.id}/review`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ decision: 'block' });
    expect(blockRes.status).toBe(200);

    const blockedRetry = await request(app)
      .post(`/api/v1/groups/${tripId}/join-requests`)
      .set('Authorization', `Bearer ${dave.token}`)
      .send({});
    expect(blockedRetry.status).toBe(403);
  });

  it('does not overbook when two requests are approved concurrently for the final spot', async () => {
    const owner = await registerUser({
      name: 'Capacity Owner',
      email: 'capacity-owner@example.com',
    });
    const bob = await registerUser({
      name: 'Bob Applicant',
      email: 'capacity-bob@example.com',
    });
    const carol = await registerUser({
      name: 'Carol Applicant',
      email: 'capacity-carol@example.com',
    });

    const tripRes = await request(app)
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        kind: 'trip',
        name: 'One Spot Left',
        visibility: 'public',
        maxMembers: 2,
      });
    const tripId = tripRes.body.data.group.id;

    const joinRequests = await Promise.all(
      [bob, carol].map((applicant) =>
        request(app)
          .post(`/api/v1/groups/${tripId}/join-requests`)
          .set('Authorization', `Bearer ${applicant.token}`)
          .send({})
      )
    );
    expect(joinRequests.map((res) => res.status)).toEqual([201, 201]);

    const approvals = await Promise.all(
      joinRequests.map((res) =>
        request(app)
          .post(`/api/v1/groups/${tripId}/join-requests/${res.body.data.request.id}/review`)
          .set('Authorization', `Bearer ${owner.token}`)
          .send({ decision: 'approve' })
      )
    );

    expect(approvals.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(approvals.find((res) => res.status === 409).body.error.code).toBe('TRIP_FULL');

    const details = await request(app)
      .get(`/api/v1/groups/${tripId}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(details.body.data.group.activeMemberCount).toBe(2);
    expect(details.body.data.members.filter((member) => member.status === 'active')).toHaveLength(2);

    const pending = await request(app)
      .get(`/api/v1/groups/${tripId}/join-requests?status=pending`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(pending.body.data.requests).toHaveLength(1);
  });
});
