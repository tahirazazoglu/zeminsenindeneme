'use client'

import { useCallback, useEffect, useState } from 'react'
import { messages, timeLabel, type SupabaseClient } from '@zemin/pilot'

type Participant = { student: string; name: string; role: 'owner' | 'teammate'; status: 'attended' | 'no_show' | null }
type Match = { id: string; starts_at: string; participants: Participant[] }


// Staff mark who came to hours that started in the last day. Two no-shows within 30 days pause the
// student's new bookings and applications; correcting a mark lifts the pause straight away.
export function Attendance({ client, facilityId, facilityName }: { client: SupabaseClient; facilityId: string; facilityName: string }) {
  const [matches, setMatches] = useState<Match[] | null>(null)
  const [failed, setFailed] = useState('')
  const [saving, setSaving] = useState('')

  const load = useCallback(async (signal?: AbortSignal) => {
    let request = client.rpc('pilot_attendance', { facility_id: facilityId })
    if (signal) request = request.abortSignal(signal)
    const { data, error } = await request
    if (signal?.aborted) return
    if (error) { setFailed(messages[error.message] ?? messages.LOAD_FAILED); return }
    setFailed('')
    setMatches(data as Match[])
  }, [client, facilityId])

  useEffect(() => {
    setMatches(null)
    const abort = new AbortController()
    void load(abort.signal)
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load() }, 60000)
    return () => { abort.abort(); clearInterval(timer) }
  }, [load])

  async function mark(match: Match, participant: Participant, attended: boolean) {
    const key = `${match.id}:${participant.student}`
    setSaving(key)
    const { error } = await client.rpc('pilot_mark_attendance', { reservation_id: match.id, student_id: participant.student, attended })
    setSaving('')
    if (error) { setFailed(messages[error.message] ?? messages.CONNECTION_FAILED); return }
    await load()
  }

  return <section className="card" aria-labelledby="attendance">
    <div className="sectionTop">
      <div>
        <h2 id="attendance">Yoklama</h2>
        <p className="muted">{facilityName} · Başlamak üzere olan ve son 24 saatte oynanan maçlar. 30 gün içinde iki kez gelmeyen öğrencinin yeni rezervasyonları duraklatılır.</p>
      </div>
    </div>
    {failed && <p className="error" role="alert">{failed} <button type="button" className="linkButton" onClick={() => void load()}>Yeniden dene</button></p>}
    {!matches ? !failed && <p className="muted">Yoklama yükleniyor.</p>
      : matches.length === 0 ? <p className="muted">Yoklama alınacak maç yok.</p>
      : <ul className="attendanceList">{matches.map(match => <li key={match.id}>
        <h3>{timeLabel(match.starts_at)}</h3>
        <ul>{match.participants.map(participant => {
          const busy = saving === `${match.id}:${participant.student}`
          return <li key={participant.student} className="attendanceRow">
            <span>{participant.name}<span className="cellNote">{participant.role === 'owner' ? 'Rezervasyon sahibi' : 'Takım oyuncusu'}</span></span>
            <span className="attendanceActions" role="group" aria-label={`${participant.name} · ${timeLabel(match.starts_at)} yoklaması`}>
              <button type="button" className={participant.status === 'attended' ? '' : 'secondary'} disabled={busy}
                aria-pressed={participant.status === 'attended'} onClick={() => void mark(match, participant, true)}>Geldi</button>
              <button type="button" className={participant.status === 'no_show' ? 'dangerButton' : 'secondary'} disabled={busy}
                aria-pressed={participant.status === 'no_show'} onClick={() => void mark(match, participant, false)}>Gelmedi</button>
            </span>
          </li>
        })}</ul>
      </li>)}</ul>}
  </section>
}
