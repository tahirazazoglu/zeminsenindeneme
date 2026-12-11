import Feather from '@expo/vector-icons/Feather'
import { useEffect, type ComponentRef, type ReactNode, type Ref } from 'react'
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { RefreshableScroll } from './refreshable-scroll'
import { color, displayFont } from './theme'

type ScrollHandle = ComponentRef<typeof ScrollView>

/**
 * A task that opens over the current screen and returns to it when closed, so the student never has to
 * leave the place they started from. Closes with its button, the dimmed backdrop or Escape on the web
 * (Android back is handled by the screen that owns the sheet).
 */
export function BottomSheet({ title, meta, label, close, busy, children, footer, scrollRef, onRefresh }: {
  title: string
  meta?: string
  // Accessible name of the dialog when the visible title is not specific enough.
  label?: string
  close: () => void
  // While an action runs the sheet stays open.
  busy?: boolean
  children: ReactNode
  // Kept below the scrolling content, within thumb reach.
  footer?: ReactNode
  scrollRef?: Ref<ScrollHandle>
  onRefresh?: () => Promise<unknown>
}) {
  useEffect(() => {
    if (Platform.OS !== 'web' || busy) return
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close() }
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [busy, close])

  const content = { style: styles.scroll, contentContainerStyle: styles.content, keyboardShouldPersistTaps: 'handled' as const }
  return <View style={styles.layer}>
    <Pressable accessibilityRole="button" accessibilityLabel={`${label ?? title} panelini kapat`} disabled={busy}
      onPress={close} style={styles.scrim} />
    <View role="dialog" aria-modal aria-label={label ?? title} style={styles.sheet}>
      <View style={styles.grip} aria-hidden />
      <View style={styles.header}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.5} style={styles.title}>{title}</Text>
          {!!meta && <Text style={styles.meta}>{meta}</Text>}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Kapat" disabled={busy} onPress={close}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
          <Feather name="x" size={22} color={color.ink} aria-hidden />
        </Pressable>
      </View>
      {onRefresh
        ? <RefreshableScroll ref={scrollRef} onRefresh={onRefresh} refreshDisabled={busy} {...content}>{children}</RefreshableScroll>
        : <ScrollView ref={scrollRef} bounces={false} {...content}>{children}</ScrollView>}
      {footer}
    </View>
  </View>
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, justifyContent: 'flex-end' },
  scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(12, 31, 22, .42)' },
  sheet: { width: '100%', maxWidth: 680, alignSelf: 'center', maxHeight: '90%', backgroundColor: color.paper,
    borderTopLeftRadius: 20, borderTopRightRadius: 20, overflow: 'hidden',
    shadowColor: color.forest, shadowOpacity: .3, shadowRadius: 16, shadowOffset: { width: 0, height: -4 }, elevation: 12 },
  grip: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginTop: 8, backgroundColor: color.line },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, paddingRight: 6, paddingTop: 4, paddingBottom: 6 },
  heading: { flex: 1, gap: 2 },
  title: { color: color.ink, fontFamily: displayFont, fontSize: 28, letterSpacing: -.3 },
  meta: { color: color.muted, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  close: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: .7, transform: [{ scale: .97 }] },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: 16, paddingBottom: 20, gap: 13 },
})
