import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { Slot } from '@zemin/pilot'
import { nearestAvailableSlots, ReservationAlternatives } from './reservation-alternatives'
import { Button } from './student-controls'
import { color, displayFont } from './theme'
import type { ActionConfirmation, BookingRecovery, Confirmation } from './use-booking-flow'

export function ConfirmationDialog({ confirmation, slots, now, busy, error, confirm, cancel, close, chooseAlternative, reloadAlternatives }: {
  confirmation: Confirmation
  // The current schedule; a recovery sheet offers its nearest open slots once it has reloaded.
  slots: Slot[]
  now: number
  busy: boolean
  error: string
  confirm: (action: ActionConfirmation) => void
  // Dismisses the sheet and the error it showed.
  cancel: () => void
  // Dismisses a recovery sheet.
  close: () => void
  chooseAlternative: (recovery: BookingRecovery, slot: Slot) => void
  reloadAlternatives: (recovery: BookingRecovery) => void
}) {
  return <Modal visible transparent animationType="none" onRequestClose={() => { if (!busy) cancel() }}>
    <View style={styles.overlay}>
      <SafeAreaView edges={['bottom']} accessibilityViewIsModal style={styles.dialog}>
        <ScrollView bounces={false} contentContainerStyle={styles.dialogContent}>
          {'slot' in confirmation ? <>
            <Text accessibilityRole="header" style={styles.dialogTitle}>
              {confirmation.reason === 'SLOT_TAKEN' ? 'Bu saat doldu' : 'Bu saat artık açık değil'}
            </Text>
            <Text style={styles.body}>{confirmation.slot.facility_name}</Text>
            <ReservationAlternatives
              slots={confirmation.status === 'ready' ? nearestAvailableSlots(slots, confirmation.slot, now) : []}
              status={confirmation.status} busy={busy}
              choose={slot => chooseAlternative(confirmation, slot)}
              reload={() => reloadAlternatives(confirmation)}
              close={close}
            />
          </> : <>
            <Text accessibilityRole="header" style={styles.dialogTitle}>{confirmation.title ?? 'İşlemi onayla'}</Text>
            <Text style={styles.body}>{confirmation.label}</Text>
            {confirmation.details?.map(detail => <View key={detail.label} style={styles.detail}>
              <Text style={styles.small}>{detail.label}</Text>
              <Text style={styles.detailValue}>{detail.value}</Text>
            </View>)}
            {error !== '' && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            <View style={styles.dialogActions}>
              <Button label={confirmation.actionLabel ?? 'Onayla'} disabled={busy}
                onPress={() => confirm(confirmation)} />
              <Button label="Vazgeç" secondary disabled={busy} onPress={cancel} />
            </View>
          </>}
        </ScrollView>
      </SafeAreaView>
    </View>
  </Modal>
}

export function UnsavedProfileDialog({ stay, leave }: { stay: () => void; leave: () => void }) {
  return <Modal visible transparent animationType="none" onRequestClose={stay}>
    <View style={styles.overlay}>
      <SafeAreaView edges={['bottom']} accessibilityViewIsModal role="alertdialog" aria-modal accessibilityLabel="Kaydedilmemiş değişiklikler" style={styles.dialog}>
        <View style={styles.dialogContent}>
          <Text accessibilityRole="header" style={styles.dialogTitle}>Değişiklikler kaydedilmedi</Text>
          <View style={styles.dialogActions}>
            <Button label="Düzenlemeye dön" onPress={stay} />
            <Button label="Değişiklikleri bırak" secondary onPress={leave} />
          </View>
        </View>
      </SafeAreaView>
    </View>
  </Modal>
}

const styles = StyleSheet.create({
  body: { color: color.body, fontSize: 15, lineHeight: 22 },
  small: { color: color.muted, fontSize: 13, lineHeight: 19 },
  overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: '#10241da8' },
  dialog: { width: '100%', maxWidth: 680, maxHeight: '85%', backgroundColor: color.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  dialogContent: { padding: 20, gap: 12 },
  dialogTitle: { color: color.ink, fontFamily: displayFont, fontSize: 32 },
  dialogActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 5 },
  detail: { borderTopColor: color.line, borderTopWidth: 1, paddingTop: 8, gap: 3 },
  detailValue: { color: color.ink, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  error: { color: color.danger, backgroundColor: color.dangerTint, padding: 10, borderRadius: 8 },
})
