import Feather from '@expo/vector-icons/Feather'
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ComponentRef, type Ref } from 'react'
import { ActivityIndicator, Platform, RefreshControl, ScrollView, StyleSheet, Text, View, type ScrollViewProps } from 'react-native'
import { color } from './theme'

type ScrollHandle = ComponentRef<typeof ScrollView>
type Props = ScrollViewProps & { ref?: Ref<ScrollHandle>; onRefresh: () => Promise<unknown>; refreshDisabled?: boolean }
const pullThreshold = 65

export function RefreshableScroll({ ref, onRefresh, refreshDisabled, children, contentContainerStyle, ...props }: Props) {
  const scroll = useRef<ScrollHandle>(null)
  const pullIndicator = useRef<HTMLDivElement>(null)
  useImperativeHandle(ref, () => scroll.current!, [])
  const running = useRef(false)
  const [refreshing, setRefreshing] = useState(false)
  const [failed, setFailed] = useState(false)

  const refresh = useCallback(async () => {
    if (running.current || refreshDisabled) return
    running.current = true
    setFailed(false)
    setRefreshing(true)
    try { await onRefresh() }
    catch { setFailed(true) }
    finally {
      running.current = false
      setRefreshing(false)
    }
  }, [onRefresh, refreshDisabled])

  useEffect(() => {
    if (Platform.OS !== 'web') return
    const node = scroll.current?.getScrollableNode() as HTMLElement | undefined
    if (!node) return
    const indicator = pullIndicator.current
    let start: Touch | undefined
    let wheelDistance = 0
    let lastWheel = 0
    const hidePull = () => {
      if (!indicator) return
      indicator.style.opacity = '0'
      indicator.style.transform = ''
      indicator.removeAttribute('data-ready')
    }
    const startTouch = (event: TouchEvent) => {
      start = !refreshDisabled && !running.current && node.scrollTop <= 0 && event.touches.length === 1 ? event.touches[0] : undefined
      hidePull()
    }
    const pullDistance = (touch: Touch) => {
      if (!start || touch.identifier !== start.identifier) return 0
      const y = touch.clientY - start.clientY
      return y > Math.max(8, Math.abs(touch.clientX - start.clientX) * 1.5) ? y : 0
    }
    const moveTouch = (event: TouchEvent) => {
      if (event.touches.length !== 1) start = undefined
      const distance = start && node.scrollTop <= 0 ? pullDistance(event.touches[0]) : 0
      if (!distance || running.current) {
        hidePull()
        return
      }
      if (event.cancelable) event.preventDefault()
      if (indicator) {
        const progress = Math.min(1, distance / pullThreshold)
        indicator.style.opacity = String(progress)
        indicator.style.transform = `translate(-50%, ${-12 + progress * 26}px)`
        indicator.toggleAttribute('data-ready', progress === 1)
      }
    }
    const cancelTouch = () => { start = undefined; hidePull() }
    const endTouch = (event: TouchEvent) => {
      const shouldRefresh = node.scrollTop <= 0 && Array.from(event.changedTouches).some(touch => pullDistance(touch) >= pullThreshold)
      cancelTouch()
      if (shouldRefresh) void refresh()
    }
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || node.scrollTop > 0 || event.deltaY >= 0 ||
        Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        wheelDistance = 0
        return
      }
      if (event.timeStamp - lastWheel > 220) wheelDistance = 0
      lastWheel = event.timeStamp
      if (wheelDistance >= 80) return
      wheelDistance += -event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node.clientHeight : 1)
      if (wheelDistance >= 80) void refresh()
    }
    const oldOverscroll = node.style.overscrollBehaviorY
    node.style.overscrollBehaviorY = 'contain'
    node.addEventListener('touchstart', startTouch, { passive: true })
    node.addEventListener('touchmove', moveTouch, { passive: false })
    node.addEventListener('touchend', endTouch)
    node.addEventListener('touchcancel', cancelTouch)
    node.addEventListener('wheel', wheel, { passive: true })
    return () => {
      cancelTouch()
      node.style.overscrollBehaviorY = oldOverscroll
      node.removeEventListener('touchstart', startTouch)
      node.removeEventListener('touchmove', moveTouch)
      node.removeEventListener('touchend', endTouch)
      node.removeEventListener('touchcancel', cancelTouch)
      node.removeEventListener('wheel', wheel)
    }
  }, [refresh, refreshDisabled])

  return <ScrollView {...props} ref={scroll} alwaysBounceVertical contentContainerStyle={[styles.content, contentContainerStyle]}
    refreshControl={Platform.OS !== 'web' && !refreshDisabled ? <RefreshControl refreshing={refreshing}
      onRefresh={() => void refresh()} tintColor={color.action} colors={[color.action]} /> : undefined}>
    {Platform.OS === 'web' && <button type="button" className="student-refresh" disabled={refreshDisabled} aria-busy={refreshing}
      onClick={() => void refresh()}>Sayfayı yenile</button>}
    {Platform.OS === 'web' && <div ref={pullIndicator} className="student-pull-indicator" aria-hidden="true">
      <Feather name="arrow-down" color={color.action} size={18} />
    </div>}
    {Platform.OS === 'web' && refreshing && <View role="status" accessibilityLabel="Yenileniyor" style={styles.progress} pointerEvents="none">
      <ActivityIndicator color={color.action} />
    </View>}
    {failed && <Text accessibilityRole="alert" style={styles.error}>Yenilenemedi. Tekrar dene.</Text>}
    {children}
  </ScrollView>
}

const styles = StyleSheet.create({
  content: { flexGrow: 1 },
  progress: { position: 'absolute', zIndex: 2, top: 4, alignSelf: 'center', padding: 9, backgroundColor: color.paper, borderRadius: 20 },
  error: { color: color.danger, fontSize: 13 },
})
