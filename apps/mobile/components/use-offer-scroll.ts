import { useEffect, useRef, type ComponentRef } from 'react'
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native'

// The offers page stays mounted while hidden; coming back restores where the student left it,
// and a new selection (a new version) starts again from the top.
export function useOfferScroll(visible: boolean, version: number | undefined, paused: unknown) {
  const offerScroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const offerScrollOffset = useRef(0)
  const offerScrollVersion = useRef(version)

  useEffect(() => {
    if (offerScrollVersion.current !== version) {
      offerScrollVersion.current = version
      offerScrollOffset.current = 0
    }
    if (!visible || paused) return
    const y = offerScrollOffset.current
    const frame = requestAnimationFrame(() => offerScroll.current?.scrollTo({ y, animated: false }))
    return () => cancelAnimationFrame(frame)
  }, [visible, version, paused])

  function onOfferScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    if (visible) offerScrollOffset.current = Math.max(0, event.nativeEvent.contentOffset.y)
  }

  return { offerScroll, onOfferScroll }
}
