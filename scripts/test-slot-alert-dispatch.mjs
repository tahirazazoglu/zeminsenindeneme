import assert from 'node:assert/strict'
import test from 'node:test'
import { dispatchSlotAlerts } from '../supabase/functions/slot-alerts/dispatch.ts'
import { preferredSport } from '../packages/pilot/index.ts'

test('mobile push payload opens the exact slot, tickets and dead devices are handled', async () => {
  const sent = []
  const updates = []
  await dispatchSlotAlerts([
    { id: 1, token: 'test-one', slot: 'slot-one', ticket: null },
    { id: 2, token: 'test-two', slot: 'slot-two', ticket: null },
    { id: 3, token: 'test-three', slot: 'slot-three', ticket: 'receipt-three' },
    { id: 4, token: 'test-four', slot: 'slot-four', ticket: 'receipt-four' },
  ], async (method, body) => {
    sent.push({ method, body })
    return method === 'send'
      ? { data: [{ status: 'ok', id: 'ticket-one' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }] }
      : { data: { 'receipt-three': { status: 'ok' } } }
  }, async (...args) => { updates.push(args) })
  assert.deepEqual(sent[0].body[0].data, { kind: 'slot-available', slotId: 'slot-one' })
  assert.equal('student' in sent[0].body[0].data, false)
  assert.deepEqual(sent[1].body, { ids: ['receipt-three', 'receipt-four'] })
  assert.deepEqual(updates, [[1, 'ticket', 'ticket-one'], [2, 'unregistered'], [3, 'done']])
})

test('transient send failure retains the database retry schedule', async () => {
  await assert.rejects(dispatchSlotAlerts([
    { id: 1, token: 'test-one', slot: 'slot-one', ticket: null },
  ], async () => { throw new Error('Expo HTTP 503') }, async () => { assert.fail('a failed send must not finish the job') }), /503/)
})

test('Turkish facility sport names map to saved preferences', () => {
  assert.equal(preferredSport('Halı Saha'), 'football')
  assert.equal(preferredSport('Tenis'), 'tennis')
  assert.equal(preferredSport('YÜZME'), 'swimming')
  assert.equal(preferredSport('Atletizm'), 'running')
  assert.equal(preferredSport('Basketbol'), 'basketball')
  assert.equal(preferredSport('Voleybol'), undefined)
})
