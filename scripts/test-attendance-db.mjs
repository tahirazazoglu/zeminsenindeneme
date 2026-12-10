import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

// Runs after 20261211000100_attendance.sql on top of every earlier migration.
export async function testAttendance({ db, a, b, c, staff, guest, facility }) {
  const run = async (connection, operation, payload) =>
    (await connection.query('select public.pilot_action($1,$2,$3) as value', [operation, payload, randomUUID()])).rows[0].value.id
  const roster = async connection => (await connection.query('select public.pilot_attendance($1) as value', [facility.id])).rows[0].value
  const mark = (connection, reservation, student, attended) =>
    connection.query('select public.pilot_mark_attendance($1,$2,$3)', [reservation, student, attended])
  const standing = async connection => (await connection.query('select public.pilot_my_standing() as value')).rows[0].value
  const student = { a: 'aaaa0000-0000-4000-8000-000000000001', b: 'aaaa0000-0000-4000-8000-000000000002', c: 'aaaa0000-0000-4000-8000-000000000003' }
  const price = (await db.query('select price from pilot.facilities where id = $1', [facility.id])).rows[0].price
  const newSlot = async hours => (await db.query(`insert into pilot.slots(facility, starts_at)
    values ($1, date_trunc('hour', now()) + $2 * interval '1 hour') returning id`, [facility.id, hours])).rows[0].id
  // Slots sit on the hour and earlier suites already use some recent hours, so move a slot to the
  // first free hour at least `hours` back (and less than a day further).
  const startedAgo = async (slot, hours) => {
    const free = (await db.query(`select h from generate_series($2::int, $2::int + 20) h
      where not exists (select 1 from pilot.slots where facility = $1 and starts_at = date_trunc('hour', now()) - h * interval '1 hour')
      order by h limit 1`, [facility.id, hours])).rows[0].h
    await db.query("update pilot.slots set starts_at = date_trunc('hour', now()) - $2 * interval '1 hour' where id = $1", [slot, free])
  }

  // A match that has started, with an accepted teammate.
  const slot1 = await newSlot(400)
  const booking1 = await run(a, 'reserve', { id: slot1, price })
  const listing = await run(a, 'create_listing', { id: booking1, capacity: 1, price: 1000, description: 'Yoklama maçı' })
  const teammate = await run(b, 'apply', { id: listing })
  await run(a, 'decide', { id: teammate, accepted: true })
  await assert.rejects(mark(staff, booking1, student.a, false), /ATTENDANCE_CLOSED/)
  await startedAgo(slot1, 0)

  await assert.rejects(roster(a), /FORBIDDEN/)
  await assert.rejects(guest.query('select public.pilot_attendance($1)', [facility.id]), /permission denied/)
  const listed = (await roster(staff)).find(item => item.id === booking1)
  assert.deepEqual(listed.participants.map(item => [item.student, item.role, item.status]),
    [[student.a, 'owner', null], [student.b, 'teammate', null]])
  await assert.rejects(mark(b, booking1, student.a, false), /FORBIDDEN/)
  await assert.rejects(mark(staff, booking1, student.c, false), /FORBIDDEN/)
  await assert.rejects(mark(staff, booking1, student.a, null), /INVALID_INPUT/)
  await mark(staff, booking1, student.b, true)
  await mark(staff, booking1, student.a, false)
  await mark(staff, booking1, student.a, false)
  assert.equal((await standing(a)).recent_no_shows, 1)
  assert.equal((await standing(a)).suspended_until, null)
  assert.deepEqual((await standing(b)).attendance, [{ reservation: booking1, status: 'attended' }])
  await assert.rejects(standing(staff), /FORBIDDEN/)

  // A second no-show within 30 days pauses new bookings and applications.
  const slot2 = await newSlot(401)
  const booking2 = await run(a, 'reserve', { id: slot2, price })
  await startedAgo(slot2, 1)
  await mark(staff, booking2, student.a, false)
  const paused = await standing(a)
  assert.equal(paused.recent_no_shows, 2)
  assert.ok(Date.parse(paused.suspended_until) > Date.now() + 29 * 86400000)
  const slot3 = await newSlot(402)
  await assert.rejects(run(a, 'reserve', { id: slot3, price }), /BOOKING_SUSPENDED/)
  const slot4 = await newSlot(403)
  const openListing = await run(c, 'create_listing', { id: await run(c, 'reserve', { id: slot4, price }), capacity: 2, price: 1000, description: 'Açık maç' })
  await assert.rejects(run(a, 'apply', { id: openListing }), /BOOKING_SUSPENDED/)

  // Staff can correct a mark, which lifts the pause straight away.
  await mark(staff, booking2, student.a, true)
  assert.equal((await standing(a)).suspended_until, null)
  await run(a, 'reserve', { id: slot3, price })

  // Marks older than a day are closed.
  await startedAgo(slot2, 25)
  await assert.rejects(mark(staff, booking2, student.a, false), /ATTENDANCE_CLOSED/)
  assert.equal((await roster(staff)).some(item => item.id === booking2), false)
}
