import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

// Runs after 20261210000100_operations_hardening.sql is applied on top of every earlier migration.
export async function testOperations({ db, a, b, c, staff, guest, facility, otherFacility, action, dashboard }) {
  const run = async (connection, operation, payload, id = randomUUID()) =>
    (await connection.query('select public.pilot_action($1,$2,$3) as value', [operation, payload, id])).rows[0].value
  const balance = async connection => (await dashboard(connection)).balance
  const hour = offset => new Date(Math.floor(Date.now() / 3600000) * 3600000 + offset * 3600000).toISOString()
  for (const student of ['aaaa0000-0000-4000-8000-000000000001', 'aaaa0000-0000-4000-8000-000000000002', 'aaaa0000-0000-4000-8000-000000000003']) {
    await db.query("insert into pilot.ledger(member,kind,reference,amount) values ($1,'initial_credit',gen_random_uuid(),500000)", [student])
  }
  await db.query('update pilot.facilities set price = 60000, advance_days = 30, cancel_minutes = 120 where id = $1', [facility.id])

  // Payload validation returns domain codes instead of raw SQL errors.
  for (const payload of [
    { id: facility.id, price: null, advance_days: 7, cancel_minutes: 60 },
    { id: facility.id, price: 'abc', advance_days: 7, cancel_minutes: 60 },
    { id: facility.id, price: 60000 },
    { id: facility.id, price: 60000, advance_days: 7, cancel_minutes: 60, max_active_per_student: 0 },
    { id: facility.id, price: 1.5, advance_days: 7, cancel_minutes: 60 },
  ]) await assert.rejects(run(staff, 'facility_rules', payload), /INVALID_INPUT/)
  await assert.rejects(run(a, 'reserve', { id: 'nope', price: 1 }), /INVALID_INPUT/)
  await assert.rejects(run(a, 'reserve', { price: 1 }), /INVALID_INPUT/)
  await assert.rejects(run(staff, 'add_slot', { id: facility.id, starts_at: 'yesterday-ish' }), /INVALID_SLOT/)

  // Bulk publication skips existing hours, rejects any past or misaligned hour, and is staff-scoped.
  const hours = [200, 201, 202, 203].map(hour)
  await assert.rejects(run(staff, 'add_slots', { id: otherFacility.id, starts_at: hours }), /FORBIDDEN/)
  await assert.rejects(run(a, 'add_slots', { id: facility.id, starts_at: hours }), /FORBIDDEN/)
  await assert.rejects(run(staff, 'add_slots', { id: facility.id, starts_at: [hour(-1)] }), /INVALID_SLOT/)
  await assert.rejects(run(staff, 'add_slots', { id: facility.id, starts_at: [hour(210).replace(':00:00', ':30:00')] }), /INVALID_SLOT/)
  await assert.rejects(run(staff, 'add_slots', { id: facility.id, starts_at: [] }), /INVALID_INPUT/)
  await assert.rejects(run(staff, 'add_slots', { id: facility.id, starts_at: Array.from({ length: 201 }, (_, i) => hour(300 + i)) }), /INVALID_INPUT/)
  assert.deepEqual(await run(staff, 'add_slots', { id: facility.id, starts_at: hours.slice(0, 2) }), { id: facility.id, created: 2 })
  assert.deepEqual(await run(staff, 'add_slots', { id: facility.id, starts_at: [...hours, hours[3]] }), { id: facility.id, created: 2 })
  const { rows: bulk } = await db.query('select id, starts_at from pilot.slots where facility = $1 and starts_at = any($2::timestamptz[]) order by starts_at',
    [facility.id, hours])
  assert.equal(bulk.length, 4)

  // Fair-use limit per facility, configurable by staff.
  const ruleRequest = randomUUID()
  await run(staff, 'facility_rules', { id: facility.id, price: 60000, advance_days: 30, cancel_minutes: 120, max_active_per_student: 1 }, ruleRequest)
  const { rows: activeBefore } = await db.query(`select count(*)::int as n from pilot.reservations r join pilot.slots s on s.id = r.slot
    where r.student = $1 and r.status = 'confirmed' and s.facility = $2 and s.starts_at > now()`, ['aaaa0000-0000-4000-8000-000000000001', facility.id])
  assert.equal(activeBefore[0].n, 0)
  const booked = (await run(a, 'reserve', { id: bulk[0].id, price: 60000 })).id
  await assert.rejects(run(a, 'reserve', { id: bulk[1].id, price: 60000 }), /BOOKING_LIMIT/)
  await run(staff, 'facility_rules', { id: facility.id, price: 60000, advance_days: 30, cancel_minutes: 120, max_active_per_student: 3 })
  assert.equal((await dashboard(staff)).facilities.find(item => item.id === facility.id).max_active_per_student, 3)

  // Listing price cannot turn a booking into profit: owner income stays within the court fee.
  await assert.rejects(run(a, 'create_listing', { id: booked, capacity: 2, price: 30501, description: 'Maç' }), /LISTING_PRICE_LIMIT/)
  await assert.rejects(run(a, 'create_listing', { id: booked, capacity: 2.5, price: 1000, description: 'Maç' }), /INVALID_INPUT/)
  await assert.rejects(run(a, 'create_listing', { id: booked, capacity: 2, price: 1000, description: '   ' }), /INVALID_INPUT/)
  const listing = (await run(a, 'create_listing', { id: booked, capacity: 1, price: 30000, description: 'Maç' })).id

  // Withdrawing a pending application releases the hold; a decided one cannot be withdrawn.
  const bStart = await balance(b)
  const cStart = await balance(c)
  const fromB = (await run(b, 'apply', { id: listing })).id
  const fromC = (await run(c, 'apply', { id: listing })).id
  assert.equal(await balance(b), bStart - 30000)
  await assert.rejects(run(c, 'withdraw', { id: fromB }), /FORBIDDEN/)
  const withdrawRequest = randomUUID()
  await run(c, 'withdraw', { id: fromC }, withdrawRequest)
  await run(c, 'withdraw', { id: fromC }, withdrawRequest)
  assert.equal(await balance(c), cStart)
  assert.equal((await dashboard(c)).applications.find(item => item.id === fromC).status, 'withdrawn')
  await assert.rejects(run(a, 'decide', { id: fromC, accepted: true }), /FORBIDDEN/)
  await assert.rejects(run(c, 'apply', { id: listing }), /ALREADY_EXISTS/)

  // Filling the listing releases the remaining pending holds right away.
  const listing2 = (await run(a, 'create_listing', { id: (await run(a, 'reserve', { id: bulk[1].id, price: 60000 })).id, capacity: 1, price: 20000, description: 'Tenis' })).id
  const first = (await run(b, 'apply', { id: listing2 })).id
  const second = (await run(c, 'apply', { id: listing2 })).id
  await assert.rejects(run(a, 'decide', { id: first, accepted: 'yes' }), /INVALID_INPUT/)
  await run(a, 'decide', { id: first, accepted: true })
  assert.equal((await db.query('select status from pilot.applications where id = $1', [second])).rows[0].status, 'rejected')
  assert.equal(await balance(c), cStart)
  await assert.rejects(run(c, 'withdraw', { id: second }), /FORBIDDEN/)

  // Staff cancellation refunds the booking and every hold, closes the hour and records the reason.
  const aBefore = await balance(a)
  const bBefore = await balance(b)
  await db.query('insert into pilot.slot_watches(student, slot) values ($1,$2)', ['aaaa0000-0000-4000-8000-000000000003', bulk[1].id])
  const reservation2 = (await db.query('select reservation from pilot.listings where id = $1', [listing2])).rows[0].reservation
  await assert.rejects(run(a, 'staff_cancel', { id: reservation2, reason: 'Yağmur' }), /FORBIDDEN/)
  await assert.rejects(run(staff, 'staff_cancel', { id: reservation2, reason: ' x ' }), /INVALID_INPUT/)
  const cancelRequest = randomUUID()
  await run(staff, 'staff_cancel', { id: reservation2, reason: 'Saha   bakımda' }, cancelRequest)
  await run(staff, 'staff_cancel', { id: reservation2, reason: 'Saha   bakımda' }, cancelRequest)
  await assert.rejects(run(staff, 'staff_cancel', { id: reservation2, reason: 'Saha bakımda' }), /FORBIDDEN/)
  assert.equal(await balance(a), aBefore + 60000)
  assert.equal(await balance(b), bBefore + 20000)
  const mine = (await dashboard(a)).reservations.find(item => item.id === reservation2)
  assert.equal(mine.cancelled_by, 'staff')
  assert.equal(mine.cancel_reason, 'Saha bakımda')
  assert.equal((await dashboard(a)).listings.find(item => item.id === listing2).status, 'cancelled')
  assert.equal((await db.query('select published from pilot.slots where id = $1', [bulk[1].id])).rows[0].published, false)
  assert.equal((await db.query('select opened_at from pilot.slot_watches where slot = $1', [bulk[1].id])).rows[0].opened_at, null)
  assert.equal((await dashboard(a)).reservations.find(item => item.id === booked).cancelled_by, null)

  // Staff see accepted teammates under a booking and today's started hours.
  await run(a, 'decide', { id: fromB, accepted: true })
  const roster = (await dashboard(staff)).reservations.find(item => item.id === booked)
  const bName = (await db.query('select name from pilot.profiles where id = $1', ['aaaa0000-0000-4000-8000-000000000002'])).rows[0].name
  assert.deepEqual(roster.team, [bName])
  assert.equal((await dashboard(a)).reservations.find(item => item.id === booked).team, null)
  await run(a, 'cancel', { id: booked })
  assert.equal((await dashboard(a)).reservations.find(item => item.id === booked).cancelled_by, 'student')

  // A broken listing is skipped by settlement instead of blocking every write.
  const stuck = (await run(a, 'create_listing', { id: (await run(a, 'reserve', { id: bulk[2].id, price: 60000 })).id, capacity: 1, price: 20000, description: 'Kırık' })).id
  const stuckApplication = (await run(b, 'apply', { id: stuck })).id
  await db.query("insert into pilot.ledger(member,kind,reference,amount) values ($1,'application_release',$2,1)", ['aaaa0000-0000-4000-8000-000000000002', stuckApplication])
  await db.query("update pilot.slots set starts_at = date_trunc('hour', now()) - interval '1 hour' where id = $1", [bulk[2].id])
  await db.query('select pilot.settle_due()')
  assert.equal((await db.query('select status from pilot.listings where id = $1', [stuck])).rows[0].status, 'open')
  await run(staff, 'add_slot', { id: facility.id, starts_at: hour(230) })
  await db.query("delete from pilot.ledger where kind = 'application_release' and reference = $1", [stuckApplication])
  await db.query('select pilot.settle_due()')
  assert.equal((await db.query('select status from pilot.applications where id = $1', [stuckApplication])).rows[0].status, 'expired')

  // Money invariants over everything the suite has done.
  const { rows: applicationDrift } = await db.query(`select a.id, a.status, coalesce(sum(l.amount), 0)::int as total, a.price from pilot.applications a
    left join pilot.ledger l on l.reference = a.id and l.kind in ('application_hold', 'application_release', 'listing_income', 'platform_fee')
    group by a.id having coalesce(sum(l.amount), 0) <> case when a.status in ('pending', 'accepted') then -a.price else 0 end`)
  assert.deepEqual(applicationDrift, [])
  const { rows: reservationDrift } = await db.query(`select r.id from pilot.reservations r
    left join pilot.ledger l on l.reference = r.id and l.kind in ('reservation_charge', 'reservation_refund')
    group by r.id having coalesce(sum(l.amount), 0) <> case when r.status = 'confirmed' then -r.price else 0 end`)
  assert.deepEqual(reservationDrift, [])
  const { rows: negative } = await db.query('select member from pilot.ledger where member is not null group by member having sum(amount) < 0')
  assert.deepEqual(negative, [])

  // The rewritten contact list matches the original OR definition for every student.
  const { rows: contactDrift } = await db.query(`select p.id from pilot.profiles p where p.role = 'student' and
    (select count(*) from pilot.team_contacts(p.id)) <> (select count(*) from pilot.applications a
      join pilot.listings l on l.id = a.listing join pilot.reservations r on r.id = l.reservation
      where p.id in (a.student, r.student))`)
  assert.deepEqual(contactDrift, [])
  assert.ok((await b.query('select jsonb_array_length(public.pilot_team_inbox()) as n')).rows[0].n >= 0)

  // Display names cannot hide bidirectional or zero-width characters.
  await assert.rejects(a.query('select public.pilot_update_display_name($1)', ['Tesis Görevlisi‮']), /INVALID_DISPLAY_NAME/)
  await assert.rejects(a.query('select public.pilot_update_display_name($1)', ['Ay​şe']), /INVALID_DISPLAY_NAME/)

  // Every public function an anonymous visitor can run is deliberate.
  const { rows: open } = await guest.query(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute') order by 1`)
  assert.deepEqual(open.map(row => row.proname), ['campus_offers', 'campus_partners', 'pilot_campus_bookable'])
  const { rows: internal } = await guest.query(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'pilot' and has_function_privilege('authenticated', p.oid, 'execute')
      and has_schema_privilege('authenticated', n.oid, 'usage')`)
  assert.deepEqual(internal, [])

  assert.equal((await db.query('select pilot.purge_requests() as n')).rows[0].n, 0)
  await db.query("update pilot.requests set created_at = now() - interval '31 days' where id = $1", [ruleRequest])
  assert.equal((await db.query('select pilot.purge_requests() as n')).rows[0].n, 1)
}
