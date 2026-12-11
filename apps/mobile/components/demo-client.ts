import { createClient, maxListingPrice, type CampusOffer, type CampusPartner, type Dashboard, type Facility, type Listing,
  type Slot, type SlotAlert, type StudentDetails, type TeamInboxItem, type TeamMessage, type TeamThread } from '@zemin/pilot'

export const demoEmail = 'ogrenci@zeminsenin.example'
export const demoCode = '654321'
const studentId = '00000000-0000-4000-8000-000000000001'
const origin = 'https://zemin-demo.invalid'
const hour = 3_600_000
const day = 24 * hour

export function createDemoClient() {
  const now = Date.now()
  const tomorrow = Math.floor((now + 3 * hour) / day) * day + day - 3 * hour
  const slotStart = (offset: number, time: number) => new Date(tomorrow + offset * day + time * hour).toISOString()
  const practice = { offset: 1, time: 18 }
  const facilities: Facility[] = [
    { id: 'demo-football', name: 'Vadi Halı Saha', sport: 'Halı saha', campus_map_key: 'vadi-football', price: 60000, advance_days: 7, cancel_minutes: 120, max_active_per_student: 3 },
    { id: 'demo-tennis', name: 'Vadi Tenis Kortları', sport: 'Tenis', campus_map_key: 'vadi-tennis', price: 20000, advance_days: 7, cancel_minutes: 60, max_active_per_student: 3 },
  ]
  const slots: Slot[] = Array.from({ length: 4 }, (_, offset) => [16, 17, 18, 19].flatMap(time => facilities.map(facility => ({
    id: `${facility.id}-${offset}-${time}`, facility: facility.id, facility_name: facility.name,
    starts_at: slotStart(offset, time),
    price: facility.price, published: true,
    booked: (offset === 0 && time === 17) || (offset === 0 && time === 18 && facility.id === facilities[1].id) || (offset === practice.offset && time === practice.time && facility.id === facilities[1].id),
  })))).flat()
  const listings: Listing[] = [
    { id: 'demo-match', reservation: 'demo-match-booking', facility_id: facilities[0].id, facility_name: facilities[0].name,
      starts_at: slots[2].starts_at, owner_name: 'Ece D.', description: 'Akşam maçına iki oyuncu arıyoruz. Her seviyeye açık.',
      capacity: 2, filled: 0, price: 8000, mine: false, status: 'open', approval: false },
    { id: 'demo-tennis-team', reservation: 'demo-team-booking', facility_id: facilities[1].id, facility_name: facilities[1].name,
      starts_at: slotStart(0, 18), owner_name: 'Can K.', description: 'Çiftler tenisi için bir oyuncu arıyoruz.',
      capacity: 2, filled: 1, price: 3500, mine: false, status: 'open', approval: false },
    { id: 'demo-tennis-practice', reservation: 'demo-practice-booking', facility_id: facilities[1].id, facility_name: facilities[1].name,
      starts_at: slotStart(practice.offset, practice.time), owner_name: 'Selin A.',
      description: 'Akşam antrenmanı için bir tenis partneri arıyorum.', capacity: 1, filled: 0, price: 5000, mine: false, status: 'open', approval: true },
  ]
  const data: Dashboard = {
    profile: { id: studentId, name: 'Deniz Yılmaz', role: 'student' }, balance: 150000, preferred_sports: ['football'],
    facilities, slots, reservations: [], listings,
    applications: [{ id: 'demo-thread', listing: listings[1].id, student_name: 'Deniz Yılmaz', price: 3500, mine: true, status: 'accepted' }],
    movements: [{ id: 1, kind: 'initial_credit', amount: 150000, created_at: new Date(now).toISOString() }],
  }
  const threads = new Map<string, TeamThread>([['demo-thread', {
    application: 'demo-thread', other_name: 'Can K.', facility_name: facilities[1].name,
    starts_at: listings[1].starts_at, writable: true,
    messages: [{ id: 1, template: 'meet_at', proposed_at: new Date(Date.parse(listings[1].starts_at) - 15 * 60_000).toISOString(),
      created_at: new Date(now).toISOString(), mine: false }],
  }]])
  const unread = new Set(threads.keys())
  const saved = new Set<string>()
  const watched = new Set<string>()
  let details: StudentDetails = { faculty: null, department: null, study_year: null, sports: ['football'] }
  const partners: CampusPartner[] = [
    { id: '00000000-0000-4000-8000-000000000002', name: 'Kampüs Büfe', category: 'food', address: 'Çiftlikköy Kampüsü · örnek konum', longitude: 34.5271, latitude: 36.7798 },
    { id: '00000000-0000-4000-8000-000000000003', name: 'Kampüs Kırtasiye', category: 'study', address: 'Çiftlikköy Kampüsü · örnek konum', longitude: 34.5258, latitude: 36.781 },
  ]
  const offers: CampusOffer[] = partners.map((partner, index) => ({
    id: `demo-offer-${index}`, business_id: partner.id, business_name: partner.name,
    category: partner.category, address: partner.address, longitude: partner.longitude, latitude: partner.latitude,
    title: index ? '10 sayfa siyah-beyaz çıktı' : 'Menünün yanında çay ikramı',
    description: index ? 'Öğrenciye özel örnek çıktı fırsatı.' : 'Öğrenci menüsüyle birlikte bir bardak çay ikramı.',
    terms: 'Bu kampanya yalnızca gösterim amaçlıdır.',
    starts_at: new Date(now).toISOString(), ends_at: new Date(now + 30 * day).toISOString(),
    sponsored_until: null, code: null, verified_redemption: true,
  }))
  const success = (result: unknown) => Response.json(result)
  const failure = (message: string) => Response.json({ message, code: 'P0001' }, { status: 400 })
  const movement = (kind: string, amount: number) => {
    data.balance += amount
    data.movements.unshift({ id: data.movements.length + 1, kind, amount, created_at: new Date().toISOString() })
  }

  function action(operation: string, payload: Record<string, unknown>) {
    const id = String(payload.id)
    if (operation === 'reserve') {
      const slot = slots.find(item => item.id === id)
      const facility = facilities.find(item => item.id === slot?.facility)
      if (!slot || !facility || slot.booked || Date.parse(slot.starts_at) <= Date.now()) return failure('SLOT_TAKEN')
      if (data.reservations.filter(item => item.facility === facility.id && item.status === 'confirmed'
        && Date.parse(item.starts_at) > Date.now()).length >= facility.max_active_per_student) return failure('BOOKING_LIMIT')
      if (data.balance < slot.price) return failure('INSUFFICIENT_BALANCE')
      slot.booked = true
      const reservation = {
        id: `reservation-${data.reservations.length + 1}`, facility: facility.id, facility_name: facility.name,
        starts_at: slot.starts_at, student_name: data.profile.name, status: 'confirmed' as const, price: slot.price,
        cancel_minutes: facility.cancel_minutes, listing_id: null, cancelled_by: null, cancel_reason: null, team: null,
      }
      data.reservations.push(reservation)
      movement('reservation_charge', -slot.price)
      return success({ id: reservation.id })
    }
    if (operation === 'cancel') {
      const reservation = data.reservations.find(item => item.id === id && item.status === 'confirmed')
      if (!reservation) return failure('NOT_FOUND')
      reservation.status = 'cancelled'
      reservation.cancelled_by = 'student'
      const slot = slots.find(item => item.facility === reservation.facility && item.starts_at === reservation.starts_at)
      if (slot) slot.booked = false
      const listing = listings.find(item => item.id === reservation.listing_id)
      if (listing) listing.status = 'cancelled'
      movement('reservation_refund', reservation.price)
      return success({ id })
    }
    if (operation === 'create_listing') {
      const reservation = data.reservations.find(item => item.id === id && item.status === 'confirmed' && !item.listing_id)
      if (!reservation) return failure('NOT_FOUND')
      if (Number(payload.price) > maxListingPrice(reservation.price, Number(payload.capacity))) return failure('LISTING_PRICE_LIMIT')
      reservation.listing_id = `listing-${listings.length + 1}`
      listings.push({ id: reservation.listing_id, reservation: id, facility_id: reservation.facility, facility_name: reservation.facility_name,
        starts_at: reservation.starts_at, owner_name: data.profile.name, description: String(payload.description),
        capacity: Number(payload.capacity), filled: 0, price: Number(payload.price), mine: true, status: 'open', approval: payload.approval === true })
      return success({ id: reservation.listing_id })
    }
    if (operation === 'apply') {
      const listing = listings.find(item => item.id === id && !item.mine && item.status === 'open')
      if (!listing || data.applications.some(item => item.listing === id)) return failure('NOT_FOUND')
      if (listing.filled >= listing.capacity) return failure('LISTING_FULL')
      const busyAt = new Set([
        ...data.reservations.filter(item => item.status === 'confirmed').map(item => item.starts_at),
        ...data.applications.filter(item => item.mine && (item.status === 'pending' || item.status === 'accepted'))
          .map(item => listings.find(other => other.id === item.listing)?.starts_at),
      ])
      if (busyAt.has(listing.starts_at)) return failure('TIME_CONFLICT')
      if (data.balance < listing.price) return failure('INSUFFICIENT_BALANCE')
      const application = `application-${data.applications.length + 1}`
      data.applications.push({ id: application, listing: id, student_name: data.profile.name, price: listing.price, mine: true,
        status: listing.approval ? 'pending' : 'accepted' })
      if (!listing.approval) listing.filled += 1
      movement('application_hold', -listing.price)
      threads.set(application, { application, other_name: listing.owner_name, facility_name: listing.facility_name,
        starts_at: listing.starts_at, writable: true, messages: [] })
      return success({ id: application })
    }
    if (operation === 'withdraw') {
      const application = data.applications.find(item => item.id === id && item.mine && item.status === 'pending')
      if (!application) return failure('FORBIDDEN')
      application.status = 'withdrawn'
      const thread = threads.get(application.id)
      if (thread) thread.writable = false
      movement('application_release', application.price)
      return success({ id })
    }
    return failure('INVALID_INPUT')
  }

  return createClient(origin, 'demo-public-key', {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false, storageKey: 'zemin-browser-demo' },
    global: { fetch: async (input, init) => {
      const request = new Request(input, init)
      const url = new URL(request.url)
      if (request.signal.aborted) throw new DOMException('Aborted', 'AbortError')
      if (url.origin !== origin) return failure('NOT_FOUND')
      const body = request.method === 'POST' && request.body ? await request.json() : {}
      const name = url.pathname.split('/').at(-1)
      if (url.pathname === '/auth/v1/verify') {
        if (body.email !== demoEmail || body.token !== demoCode) return failure('Demo hesabını kullanın.')
        const expires_at = Math.floor(Date.now() / 1000) + 8 * 3600
        return success({ access_token: 'demo-access-token', refresh_token: 'demo-refresh-token', expires_at, expires_in: 8 * 3600,
          token_type: 'bearer', user: { id: studentId, email: demoEmail, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date(now).toISOString() } })
      }
      if (url.pathname === '/auth/v1/logout') return new Response(null, { status: 204 })
      if (!url.pathname.startsWith('/rest/v1/rpc/')) return failure('NOT_FOUND')
      switch (name) {
        case 'pilot_dashboard': return success(data)
        case 'pilot_action': return action(body.operation, body.payload)
        case 'pilot_campus_bookable': return success(facilities.map(item => ({ map_key: item.campus_map_key, facility_id: item.id })))
        case 'campus_partners': return success(partners)
        case 'campus_offers': return success(offers)
        case 'campus_offer_engagement': return success(true)
        case 'campus_saved_offers': return success([...saved])
        case 'campus_set_offer_saved':
          if (body.saved) saved.add(body.offer_id)
          else saved.delete(body.offer_id)
          return success(body.saved)
        case 'campus_offer_code': return success({ code: 'DEMO2026', expires_at: new Date(Date.now() + 600_000).toISOString(), redeemed_at: null })
        case 'pilot_student_details': return success(details)
        case 'pilot_save_student_details':
          data.profile.name = body.display_name
          details = body.details
          data.preferred_sports = details.sports
          return success({ ...details, name: data.profile.name })
        case 'pilot_update_display_name':
          data.profile.name = body.display_name
          return success(data.profile.name)
        case 'pilot_slot_alerts': return success(slots.filter(slot => watched.has(slot.id)).map((slot): SlotAlert => ({
          slot_id: slot.id, facility_id: slot.facility, facility_name: slot.facility_name, starts_at: slot.starts_at,
          opened_at: slot.booked ? null : new Date(now).toISOString(), seen_at: null, available: !slot.booked,
        })))
        case 'pilot_set_slot_watch':
          if (body.enabled) watched.add(body.slot_id)
          else watched.delete(body.slot_id)
          return success(true)
        case 'pilot_read_slot_alert': watched.delete(body.slot_id); return success(true)
        case 'pilot_team_inbox': return success([...threads.values()].flatMap(({ messages, ...thread }): TeamInboxItem[] => {
          const last = messages.at(-1)
          return last ? [{ ...thread, last_at: last.created_at, last_template: last.template,
            last_proposed_at: last.proposed_at, last_mine: last.mine, unread: unread.has(thread.application) ? 1 : 0 }] : []
        }))
        case 'pilot_read_team_thread':
          unread.delete(body.application_id)
          return success(threads.get(body.application_id) ?? null)
        case 'pilot_send_team_message': {
          const thread = threads.get(body.application_id)
          if (!thread) return failure('THREAD_CLOSED')
          const message: TeamMessage = { id: thread.messages.length + 1, template: body.message_template, proposed_at: body.proposed_time,
            mine: true, created_at: new Date().toISOString() }
          thread.messages.push(message)
          return success({ id: message.id })
        }
        default: return failure('NOT_FOUND')
      }
    } },
  })
}
