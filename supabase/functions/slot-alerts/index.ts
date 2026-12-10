import { dispatchSlotAlerts, type Job } from './dispatch.ts'

const project = Deno.env.get('SUPABASE_URL')
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
const secret = Deno.env.get('SLOT_ALERT_DISPATCH_SECRET')
const expoKey = Deno.env.get('EXPO_ACCESS_TOKEN')
const encoder = new TextEncoder()

// Compares in time that depends only on the expected length, so the secret cannot be guessed byte by byte.
function sameSecret(given: string | null, expected: string) {
  const a = encoder.encode(given ?? '')
  const b = encoder.encode(expected)
  let difference = a.length ^ b.length
  for (let index = 0; index < b.length; index++) difference |= (a[index] ?? 0) ^ b[index]
  return difference === 0
}

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  if (!secret || !sameSecret(request.headers.get('x-slot-dispatch-secret'), secret)) return new Response(null, { status: 401 })
  if (!project || !serviceKey) return new Response(null, { status: 503 })
  const rpc = async <T = void>(method: string, body: object): Promise<T> => {
    const response = await fetch(`${project}/rest/v1/rpc/${method}`, {
      method: 'POST', headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
    })
    if (!response.ok) throw new Error(method + ' HTTP ' + response.status)
    return method === 'pilot_claim_slot_push' ? await response.json() as T : undefined as T
  }
  try {
    const jobs = await rpc<Job[]>('pilot_claim_slot_push', {})
    await dispatchSlotAlerts(jobs, async (endpoint, payload) => {
      const response = await fetch(`https://exp.host/--/api/v2/push/${endpoint}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(expoKey ? { Authorization: `Bearer ${expoKey}` } : {}) },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(10000),
      })
      if (!response.ok) throw new Error('Expo HTTP ' + response.status)
      return response.json()
    }, (id, outcome, ticket) => rpc('pilot_finish_slot_push', { job_id: id, outcome, ticket_value: ticket ?? null }))
    return Response.json({ claimed: jobs.length })
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Dispatch failed')
    return new Response(null, { status: 502 })
  }
})
