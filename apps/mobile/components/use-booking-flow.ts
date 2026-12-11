import { useState } from 'react'
import { dateTime, endOfSlot, listingServiceFee, timeLabel, money, type Application, type Facility, type Listing, type Reservation, type Slot } from '@zemin/pilot'
import type { usePilot } from '@zemin/pilot/react'
import type { AlternativeStatus } from './reservation-alternatives'
import { cancellationDeadline } from './reservations'

export type ActionConfirmation = { title?: string; label: string; actionLabel?: string; details?: { label: string; value: string }[]; run: () => Promise<boolean> }
export type BookingRecovery = { slot: Slot; reason: 'SLOT_TAKEN' | 'INVALID_SLOT'; status: AlternativeStatus }
export type Confirmation = ActionConfirmation | BookingRecovery

type Pilot = ReturnType<typeof usePilot>

// Every money-moving action is reviewed in a confirmation sheet first. A reservation that loses its slot
// on the server turns the sheet into a recovery view with the nearest open alternatives.
export function useBookingFlow({ act, refresh, data, refreshSlotAlerts, clearSlot, selectExactSlot, focusSlot, onReserved }: {
  act: Pilot['act']
  refresh: Pilot['refresh']
  data: Pilot['data']
  refreshSlotAlerts: () => Promise<unknown>
  clearSlot: () => void
  selectExactSlot: (slot: Slot) => void
  focusSlot: (id?: string) => void
  onReserved: (slot: Slot) => void
}) {
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)

  function reviewApplication(listing: Listing) {
    setConfirmation({
      title: listing.facility_name,
      label: `${dateTime(listing.starts_at)} – ${timeLabel(endOfSlot(listing.starts_at))}`,
      actionLabel: listing.approval ? 'İstek gönder' : 'Katıl',
      // The share is set aside now and paid to the owner at kick-off; it comes back if the match does not happen.
      details: [{ label: listing.approval ? 'Onaylanmazsan bakiyene geri döner' : 'Maç başlayınca maç sahibine geçer', value: money(listing.price) }],
      run: () => act('apply', { id: listing.id }),
    })
  }

  function reviewWithdrawal(application: Application, listing: Listing) {
    setConfirmation({
      title: listing.facility_name,
      label: `${dateTime(listing.starts_at)} – ${timeLabel(endOfSlot(listing.starts_at))}`,
      actionLabel: 'İsteği geri çek',
      details: [{ label: 'Bakiyene geri döner', value: money(application.price) }],
      run: () => act('withdraw', { id: application.id }),
    })
  }

  function reviewDecision(id: string, accepted: boolean) {
    const entry = data?.applications.find(item => item.id === id)
    if (!entry) return
    setConfirmation({
      title: entry.student_name,
      label: accepted ? 'Maça kabul et' : 'Katılma isteğini reddet',
      actionLabel: accepted ? 'Kabul et' : 'Reddet',
      details: [accepted
        ? { label: 'Maç başlayınca sana geçer (5 TL hizmet bedeli düşülür)', value: money(entry.price - listingServiceFee) }
        : { label: 'Oyuncunun bakiyesine geri döner', value: money(entry.price) }],
      run: () => act('decide', { id, accepted }),
    })
  }

  async function loadAlternatives(slot: Slot, reason: BookingRecovery['reason']) {
    const pending: BookingRecovery = { slot, reason, status: 'loading' }
    setConfirmation(pending)
    void refreshSlotAlerts().catch(() => {})
    let status: AlternativeStatus = 'error'
    try {
      if (await refresh()) status = 'ready'
    } catch {
      // The recovery sheet offers a retry without exposing a stale schedule.
    } finally {
      setConfirmation(current => current === pending ? { ...pending, status } : current)
    }
  }

  function reviewReservation(slot: Slot, facility: Facility) {
    const deadline = cancellationDeadline(slot.starts_at, facility.cancel_minutes)
    setConfirmation({
      title: facility.name,
      actionLabel: 'Rezervasyonu onayla',
      label: `${dateTime(slot.starts_at)} – ${timeLabel(endOfSlot(slot.starts_at))}`,
      details: [
        { label: 'Test bakiyesinden düşülecek', value: money(slot.price) },
        { label: 'İptal sınırı', value: Date.parse(deadline) > Date.now() ? dateTime(deadline) : 'İptal süresi geçti' },
      ],
      run: async () => {
        const success = await act('reserve', { id: slot.id, price: slot.price }, async reason => {
          if (reason !== 'SLOT_TAKEN' && reason !== 'INVALID_SLOT') return false
          clearSlot()
          focusSlot(undefined)
          await loadAlternatives(slot, reason)
          return true
        })
        if (success) onReserved(slot)
        return success
      },
    })
  }

  function reviewCancellation(item: Reservation) {
    setConfirmation({
      title: 'Rezervasyonu iptal et',
      label: `${item.facility_name} · ${dateTime(item.starts_at)}`,
      actionLabel: 'İptali onayla',
      details: [
        { label: 'Test bakiyesine iade', value: money(item.price) },
        ...(item.listing_id ? [{ label: 'Maçın', value: 'Bu rezervasyona bağlı maç kapanır; katılanların ve bekleyenlerin ücretleri iade edilir.' }] : []),
      ],
      run: () => act('cancel', { id: item.id }),
    })
  }

  function chooseAlternative(recovery: BookingRecovery, slot: Slot) {
    const facility = data?.facilities.find(item => item.id === slot.facility)
    if (!facility || Date.parse(slot.starts_at) <= Date.now()) {
      void loadAlternatives(recovery.slot, recovery.reason)
      return
    }
    selectExactSlot(slot)
    focusSlot(slot.id)
    reviewReservation(slot, facility)
  }

  function reloadAlternatives(recovery: BookingRecovery) {
    void loadAlternatives(recovery.slot, recovery.reason)
  }

  function confirm(action: ActionConfirmation) {
    void action.run().then(ok => {
      if (ok) setConfirmation(current => current === action ? null : current)
    })
  }

  return {
    confirmation, setConfirmation, confirm,
    reviewApplication, reviewWithdrawal, reviewDecision, reviewReservation, reviewCancellation,
    chooseAlternative, reloadAlternatives,
  }
}
