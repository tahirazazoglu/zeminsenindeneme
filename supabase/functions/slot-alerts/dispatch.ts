export type Job = { id: number; token: string; slot: string; ticket: string | null }
type Result = { status: 'ok' | 'error'; id?: string; details?: { error?: string } }
type Finish = (id: number, outcome: 'ticket' | 'done' | 'unregistered', ticket?: string) => Promise<void>
type ExpoRequest = (endpoint: 'send' | 'getReceipts', payload: unknown) => Promise<unknown>

function failed(result: Result | undefined) {
  const reason = result?.details?.error
  if (reason === 'DeviceNotRegistered') return 'unregistered'
  if (reason === 'MessageTooBig') return 'done'
  return undefined
}

export async function dispatchSlotAlerts(jobs: Job[], expo: ExpoRequest, finish: Finish) {
  const queued = jobs.filter(job => !job.ticket)
  const sent = jobs.filter(job => job.ticket)
  if (queued.length) {
    const response = await expo('send', queued.map(job => ({
      to: job.token, title: 'Takip ettiğin saat açıldı',
      body: 'Güncel durumu görmek için rezervasyon ekranını aç.',
      channelId: 'booking-alerts', ttl: 900, data: { kind: 'slot-available', slotId: job.slot },
    }))) as { data?: Result[] }
    await Promise.all(queued.map(async (job, index) => {
      const ticket = response?.data?.[index]
      if (ticket?.status === 'ok' && ticket.id) await finish(job.id, 'ticket', ticket.id)
      else {
        const outcome = failed(ticket)
        if (outcome) await finish(job.id, outcome)
      }
    }))
  }
  if (sent.length) {
    const response = await expo('getReceipts', { ids: sent.map(job => job.ticket) }) as { data?: Record<string, Result> }
    await Promise.all(sent.map(async job => {
      const receipt = response?.data?.[job.ticket!]
      const outcome = receipt?.status === 'ok' ? 'done' : failed(receipt)
      if (outcome) await finish(job.id, outcome)
      // Temporary errors and unavailable receipts retain the database retry schedule.
    }))
  }
}
