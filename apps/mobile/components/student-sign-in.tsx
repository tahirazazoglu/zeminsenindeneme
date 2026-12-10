import Feather from '@expo/vector-icons/Feather'
import { useRef, useState, type ComponentRef } from 'react'
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { IconButton } from './student-controls'
import { color, displayFont } from './theme'

const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const codeLength = 6

type Props = {
  busy: boolean
  error: string
  authenticate: (email: string, token?: string) => Promise<boolean>
  onReturnToMap: () => void
  returnLabel?: string
  onDemo?: () => void
}

export function StudentSignIn({ busy, error, authenticate, onReturnToMap, returnLabel = 'Haritaya dön', onDemo }: Props) {
  const [email, setEmail] = useState('')
  const [recipient, setRecipient] = useState<string>()
  const [code, setCode] = useState('')
  const [visibleError, setVisibleError] = useState(false)
  const [resent, setResent] = useState(false)
  const [operation, setOperation] = useState<'send' | 'verify' | null>(null)
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  const address = email.trim().toLowerCase()
  const verifying = recipient !== undefined
  const ready = verifying ? code.length === codeLength : validEmail.test(address)

  async function requestCode(resend = false) {
    const to = resend ? recipient : address
    if (busy || !to || !validEmail.test(to)) return
    setVisibleError(true)
    setResent(false)
    setOperation('send')
    try {
      if (await authenticate(to)) {
        setRecipient(to)
        setCode('')
        setResent(resend)
        if (resend) input.current?.focus()
      }
    } finally {
      setOperation(null)
    }
  }

  async function submit() {
    if (busy || !ready) return
    if (!recipient) {
      await requestCode()
      return
    }
    setVisibleError(true)
    setResent(false)
    setOperation('verify')
    try {
      if (await authenticate(recipient, code)) Keyboard.dismiss()
    } finally {
      setOperation(null)
    }
  }

  function editEmail() {
    setRecipient(undefined)
    setCode('')
    setVisibleError(false)
    setResent(false)
  }

  return <SafeAreaView style={styles.screen}>
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView role="main" keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel={returnLabel} onPress={onReturnToMap} disabled={busy}
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
            <Feather name="arrow-left" size={21} color={color.action} aria-hidden />
          </Pressable>
          <Text maxFontSizeMultiplier={1.65} style={styles.wordmark}>Zemin Senin</Text>
        </View>

        <View style={styles.form}>
          {onDemo ? <>
            <Text accessibilityRole="header" style={styles.title}>Öğrenci demosu</Text>
            <Text style={styles.body}>Örnek hesapla haritayı keşfet, rezervasyon yap ve Kampüs Ağı’nı dene.</Text>
            {error !== '' && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            <Pressable accessibilityRole="button" disabled={busy} onPress={onDemo}
              style={({ pressed }) => [styles.primary, busy && styles.disabled, pressed && styles.pressed]}>
              <Text style={styles.primaryText}>{busy ? 'Açılıyor…' : 'Demoyu aç'}</Text>
            </Pressable>
          </> : <>
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.65} style={styles.title}>{verifying ? 'Kodunu doğrula' : 'Giriş yap'}</Text>

          {verifying ? <>
            <View style={styles.recipient}>
              <Feather name="mail" size={17} color={color.action} aria-hidden />
              <Text style={styles.recipientAddress} selectable>{recipient}</Text>
              <IconButton icon="edit-2" label="E-postayı değiştir" disabled={busy} onPress={editEmail} />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>6 haneli giriş kodu</Text>
              <TextInput key="code" ref={input} accessibilityLabel="6 haneli giriş kodu" inputMode="numeric" autoComplete="one-time-code"
                autoFocus value={code} editable={!busy} placeholder="000000" placeholderTextColor={color.muted}
                onChangeText={value => { setCode(value.replace(/[^0-9]/g, '').slice(0, codeLength)); setVisibleError(false) }}
                returnKeyType="go" onSubmitEditing={() => void submit()} style={[styles.input, styles.code]} />
            </View>
          </> : <View style={styles.field}>
            <Text style={styles.label}>Davetli e-posta</Text>
            <TextInput key="email" ref={input} accessibilityLabel="Davetli e-posta" inputMode="email" autoComplete="email"
              autoFocus={email.length > 0} autoCapitalize="none" autoCorrect={false} spellCheck={false} value={email} editable={!busy}
              onChangeText={value => { setEmail(value); setVisibleError(false) }} returnKeyType="go"
              onSubmitEditing={() => void submit()} style={styles.input} />
          </View>}

          {visibleError && error !== '' && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          {resent && error === '' && <Text accessibilityLiveRegion="polite" style={styles.body}>Yeni kod gönderildi.</Text>}
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: !ready || busy, busy }}
            disabled={!ready || busy} onPress={() => void submit()}
            style={({ pressed }) => [styles.primary, (!ready || busy) && styles.disabled, pressed && styles.pressed]}>
            <Text style={styles.primaryText}>
              {verifying ? operation === 'verify' ? 'Kontrol ediliyor…' : 'Giriş yap' : operation === 'send' ? 'Gönderiliyor…' : 'Kod gönder'}
            </Text>
          </Pressable>
          {verifying && <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }}
            disabled={busy} onPress={() => void requestCode(true)} style={({ pressed }) => [styles.resend, pressed && styles.pressed]}>
            <Text style={styles.linkText}>{operation === 'send' ? 'Gönderiliyor…' : 'Yeni kod iste'}</Text>
          </Pressable>}
          </>}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.paper },
  fill: { flex: 1 },
  content: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 22, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  back: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  wordmark: { flexShrink: 1, color: color.action, fontFamily: displayFont, fontSize: 26 },
  form: { gap: 16, padding: 4 },
  title: { color: color.ink, fontFamily: displayFont, fontSize: 37 },
  body: { color: color.body, fontSize: 15, lineHeight: 22 },
  recipient: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 8, backgroundColor: color.tint, paddingHorizontal: 9, borderRadius: 8 },
  recipientAddress: { flexGrow: 1, flexShrink: 1, color: color.ink, fontSize: 15, fontWeight: '700' },
  linkText: { color: color.action, fontSize: 14, fontWeight: '800' },
  field: { gap: 6 },
  label: { color: color.ink, fontSize: 14, fontWeight: '700' },
  input: { minHeight: 51, backgroundColor: color.surface, color: color.ink, borderColor: color.field, borderWidth: 1, borderRadius: 9, paddingHorizontal: 12, paddingVertical: 8, fontSize: 16 },
  code: { fontSize: 23, letterSpacing: 5, fontVariant: ['tabular-nums'] },
  error: { color: color.danger, backgroundColor: color.dangerTint, padding: 10, borderRadius: 8, fontSize: 14 },
  primary: { backgroundColor: color.forest, borderRadius: 9, minHeight: 51, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 10 },
  primaryText: { color: color.accent, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  resend: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center' },
  disabled: { opacity: 0.55 },
  pressed: { opacity: 0.75 },
})
