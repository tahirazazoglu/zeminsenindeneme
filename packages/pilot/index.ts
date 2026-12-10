export { createClient } from '@supabase/supabase-js'
export type { SupabaseClient, SupportedStorage } from '@supabase/supabase-js'

export type Facility = { id: string; name: string; sport: string; campus_map_key?: string | null; price: number; advance_days: number; cancel_minutes: number; max_active_per_student: number }
export type Slot = { id: string; facility: string; facility_name: string; starts_at: string; published: boolean; booked: boolean; price: number }
export type Reservation = {
  id: string; facility: string; facility_name: string; starts_at: string; student_name: string; status: 'confirmed' | 'cancelled'
  price: number; cancel_minutes: number; listing_id: string | null
  cancelled_by: 'student' | 'staff' | null; cancel_reason: string | null
  /** Accepted teammates, only for staff. */
  team: string[] | null
}
export type Listing = { id: string; reservation: string; facility_id: string; facility_name: string; starts_at: string; owner_name: string; description: string; capacity: number; filled: number; price: number; mine: boolean; status: 'open' | 'cancelled' | 'settled' }
export type Application = { id: string; listing: string; student_name: string; price: number; mine: boolean; status: 'pending' | 'accepted' | 'rejected' | 'refunded' | 'expired' | 'settled' | 'withdrawn' }
export type Dashboard = {
  profile: { id: string; name: string; role: 'student' | 'staff' }
  balance: number
  preferred_sports?: StudentSport[]
  facilities: Facility[]
  slots: Slot[]
  reservations: Reservation[]
  listings: Listing[]
  applications: Application[]
  movements: { id: number; kind: string; amount: number; created_at: string }[]
}
export type Operations = {
  facility_rules: { id: string; price: number; advance_days: number; cancel_minutes: number; max_active_per_student?: number }
  add_slot: { id: string; starts_at: string }
  add_slots: { id: string; starts_at: string[] }
  staff_cancel: { id: string; reason: string }
  publish_slot: { id: string; published: boolean }
  reserve: { id: string; price: number }
  cancel: { id: string }
  create_listing: { id: string; capacity: number; price: number; description: string }
  apply: { id: string }
  withdraw: { id: string }
  decide: { id: string; accepted: boolean }
}

const moneyFormat = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' })
const dateFormat = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'medium', timeStyle: 'short' })
export const money = (amount: number) => moneyFormat.format(amount / 100)
export const dateTime = (value: string) => dateFormat.format(new Date(value))

const istanbul = 'Europe/Istanbul'
const calendarDate = new Intl.DateTimeFormat('sv-SE', { timeZone: istanbul, year: 'numeric', month: '2-digit', day: '2-digit' })
const calendarLabel = new Intl.DateTimeFormat('tr-TR', { timeZone: istanbul, weekday: 'short', day: 'numeric', month: 'short' })
const clockLabel = new Intl.DateTimeFormat('tr-TR', { timeZone: istanbul, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export const dayKey = (value: string) => calendarDate.format(new Date(value))
export const dayLabel = (value: string) => calendarLabel.format(new Date(value))
export const timeLabel = (value: string) => clockLabel.format(new Date(value))
export const endOfSlot = (value: string) => new Date(Date.parse(value) + 60 * 60 * 1000).toISOString()

/** Service fee kept per accepted teammate, in kuruş. */
export const listingServiceFee = 500
/** Highest per-person price for a listing: teammates may cover the court fee and the service fee, not more. */
export const maxListingPrice = (reservationPrice: number, capacity: number) =>
  Math.min(10000000, Math.floor((reservationPrice + listingServiceFee * capacity) / capacity))

export function parseMoney(input: string) {
  if (!/^\d{1,6}([.,]\d{1,2})?$/.test(input.trim())) return null
  return Math.round(Number(input.trim().replace(',', '.')) * 100)
}

export const messages: Record<string, string> = {
  FORBIDDEN: 'Bu işlem için yetkiniz yok veya kayıt artık açık değil.',
  INVALID_INPUT: 'Girdiğiniz bilgileri kontrol edin.',
  INVALID_SLOT: 'Bu saat rezervasyona açık değil.',
  PRICE_CHANGED: 'Tesis ücreti değişti. Saati yenileyip tekrar seçin.',
  SLOT_TAKEN: 'Bu saat rezerve edildi.',
  INSUFFICIENT_BALANCE: 'Test bakiyeniz yetersiz.',
  CANCELLATION_CLOSED: 'İptal süresi geçti.',
  ALREADY_EXISTS: 'Bu kayıt zaten var.',
  LISTING_FULL: 'İlan kontenjanı doldu.',
  REQUEST_REUSED: 'İşlem kimliği başka bir istek için kullanıldı.',
  BOOKING_LIMIT: 'Bu tesiste aynı anda tutabileceğin rezervasyon sınırına ulaştın.',
  LISTING_PRICE_LIMIT: 'Kişi başı tutar, saha ücretinin oyunculara düşen payını ve 5 TL hizmet bedelini aşamaz.',
  BOOKING_SUSPENDED: 'Öğrenci son 30 günde iki maça gelmediği için yeni rezervasyon ve başvuruları geçici olarak duraklatıldı.',
  ATTENDANCE_CLOSED: 'Yoklama maçtan 15 dakika önce açılır ve maçtan 24 saat sonra kapanır.',
  LOAD_FAILED: 'Veriler yüklenemedi. Yeniden deneyin.',
  RATE_LIMITED: 'Çok sık deneme yapıldı. Biraz bekleyip tekrar deneyin.',
  CONNECTION_FAILED: 'Bağlantı kurulamadı. Yeniden deneyin.',
  CODE_INVALID: 'Kod geçersiz veya süresi dolmuş.',
  CODE_NOT_SENT: 'Kod gönderilemedi. Davetli e-postanızı kontrol edin.',
  ACTION_UNCONFIRMED: 'İşlem sonucu alınamadı. Aynı işlemi yeniden deneyin.',
  SIGN_OUT_FAILED: 'Oturum kapatılamadı. Yeniden deneyin.',
}

/** The student app speaks informally ("sen"); the staff panel keeps the formal messages above. */
export const studentMessages: Record<string, string> = {
  ...messages,
  FORBIDDEN: 'Bu işlem için yetkin yok veya kayıt artık açık değil.',
  INVALID_INPUT: 'Girdiğin bilgileri kontrol et.',
  PRICE_CHANGED: 'Tesis ücreti değişti. Saati yenileyip tekrar seç.',
  INSUFFICIENT_BALANCE: 'Test bakiyen yetersiz.',
  LOAD_FAILED: 'Veriler yüklenemedi. Yeniden dene.',
  RATE_LIMITED: 'Çok sık deneme yapıldı. Biraz bekleyip tekrar dene.',
  CONNECTION_FAILED: 'Bağlantı kurulamadı. Yeniden dene.',
  CODE_NOT_SENT: 'Kod gönderilemedi. Davetli e-postanı kontrol et.',
  ACTION_UNCONFIRMED: 'İşlem sonucu alınamadı. Aynı işlemi yeniden dene.',
  SIGN_OUT_FAILED: 'Oturum kapatılamadı. Yeniden dene.',
  BOOKING_SUSPENDED: 'Son 30 günde iki maça gelmedin; yeni rezervasyon ve başvuruların geçici olarak duraklatıldı. Ayrıntı Rezervasyonlar sekmesinde.',
}

export const applicationLabels = {
  pending: 'Onay bekliyor', accepted: 'Kabul edildi', rejected: 'Reddedildi',
  refunded: 'İade edildi', expired: 'Süresi doldu', settled: 'Tamamlandı', withdrawn: 'Geri çekildi',
}

export const movementLabels: Record<string, string> = {
  initial_credit: 'Başlangıç test bakiyesi', reservation_charge: 'Rezervasyon',
  reservation_refund: 'Rezervasyon iadesi', application_hold: 'Katılım blokesi',
  application_release: 'Bloke iadesi', listing_income: 'İlan geliri',
}

export const offerCategories = { food: 'Yeme içme', study: 'Kırtasiye', sports: 'Spor', other: 'Diğer' } as const
export type OfferCategory = keyof typeof offerCategories
export type PartnerBusiness = {
  id: string
  name: string
  category: OfferCategory
  address: string
  longitude: number
  latitude: number
  active: boolean
}
export type CampusPartner = Omit<PartnerBusiness, 'active'>
export type CampusCampaign = {
  id: string
  business: string
  title: string
  description: string
  terms: string
  code: string | null
  starts_at: string
  ends_at: string
  published: boolean
  verified_redemption: boolean
}
export type CampusOffer = Pick<CampusCampaign, 'id' | 'title' | 'description' | 'terms' | 'code' | 'starts_at' | 'ends_at' | 'verified_redemption'>
  & Pick<PartnerBusiness, 'category' | 'address' | 'longitude' | 'latitude'>
  & { business_id: string; business_name: string; sponsored_until: string | null }
export type CampaignPlacement = {
  id: string
  campaign: string
  starts_at: string
  ends_at: string
  amount: number
  payment_reference: string
  confirmed_at: string
  cancelled_at: string | null
}
export type OfferAdminData = { businesses: PartnerBusiness[]; campaigns: CampusCampaign[]; placements: CampaignPlacement[] }

export type OfferCode = { code: string | null; expires_at: string; redeemed_at: string | null }
export type CashierBusiness = Pick<PartnerBusiness, 'id' | 'name'>
export type OfferReceipt = { title: string; redeemed_at: string }

export type OfferReportRow = Pick<CampusCampaign, 'id' | 'title' | 'starts_at' | 'ends_at' | 'verified_redemption'> & {
  views: number
  map_visits: number
  saves: number
  redemptions: number
}

export const studentSports = {
  football: 'Halı saha', basketball: 'Basketbol', tennis: 'Tenis', running: 'Koşu', swimming: 'Yüzme',
} as const
export type StudentSport = keyof typeof studentSports
export type StudentYear = 'prep' | '1' | '2' | '3' | '4' | '5' | '6' | 'graduate'
export type StudentDetails = {
  faculty: string | null
  department: string | null
  study_year: StudentYear | null
  sports: StudentSport[]
}

export const teamTemplates = {
  meet_at: { label: 'Buluşma saati öner', timed: true },
  arrive_at: { label: 'Varış saatini bildir', timed: true },
  see_you: { label: 'Görüşürüz', timed: false },
  at_entrance: { label: 'Tesis girişindeyim', timed: false },
} as const
export type TeamTemplate = keyof typeof teamTemplates
export type TeamContact = {
  application: string
  other_name: string
  facility_name: string
  starts_at: string
  writable: boolean
}
export type TeamMessage = {
  id: number
  template: TeamTemplate
  proposed_at: string | null
  created_at: string
  mine: boolean
}
export type TeamThread = TeamContact & { messages: TeamMessage[] }
export type TeamInboxItem = TeamContact & {
  last_at: string
  last_template: TeamTemplate
  last_proposed_at: string | null
  last_mine: boolean
  unread: number
}

export function teamMessageText(template: TeamTemplate, proposedAt: string | null, startsAt: string) {
  const when = proposedAt && dayKey(proposedAt) !== dayKey(startsAt)
    ? `${dayLabel(proposedAt)} ${timeLabel(proposedAt)}` : proposedAt ? timeLabel(proposedAt) : ''
  switch (template) {
    case 'meet_at': return `Saat ${when} civarında tesis girişinde buluşalım mı?`
    case 'arrive_at': return `Saat ${when} civarında tesiste olurum.`
    case 'see_you': return 'Görüşürüz!'
    case 'at_entrance': return 'Tesis girişindeyim.'
  }
}


export type SlotAlert = {
  slot_id: string
  facility_id: string
  facility_name: string
  starts_at: string
  opened_at: string | null
  seen_at: string | null
  available: boolean
}

export function preferredSport(sport: string | undefined): StudentSport | undefined {
  const name = sport?.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i').trim()
  if (name === 'futbol' || name === 'hali saha' || name === 'football') return 'football'
  if (name === 'basketbol' || name === 'basketball') return 'basketball'
  if (name === 'tenis' || name === 'tennis') return 'tennis'
  if (name === 'atletizm' || name === 'kosu' || name === 'running') return 'running'
  if (name === 'yuzme' || name === 'swimming') return 'swimming'
}
