import { memo, useEffect, useRef } from 'react'
import { StyleSheet } from 'react-native'
import WebView, { type WebViewMessageEvent } from 'react-native-webview'
import { campusMapHTML, encodeMapState, readMapEvent, type CampusMapProps } from './map-bridge'

const source = { html: campusMapHTML }
const originWhitelist = ['*']

export const CampusMap = memo(function CampusMap({ state, onEvent, interactive }: CampusMapProps) {
  const viewer = useRef<WebView<unknown>>(null)

  useEffect(() => viewer.current?.postMessage(encodeMapState(state)), [state])

  function receive(event: WebViewMessageEvent) {
    const message = readMapEvent(event.nativeEvent.data)
    if (!message) return
    if (message.type === 'ready') viewer.current?.postMessage(encodeMapState(state))
    onEvent(message)
  }

  return <WebView<unknown>
    ref={viewer}
    accessibilityElementsHidden={!interactive}
    importantForAccessibility={interactive ? 'auto' : 'no-hide-descendants'}
    source={source}
    style={styles.map}
    originWhitelist={originWhitelist}
    onShouldStartLoadWithRequest={request => request.url === 'about:blank'}
    onMessage={receive}
    onError={() => onEvent({ type: 'error' })}
    onContentProcessDidTerminate={() => onEvent({ type: 'error' })}
    onRenderProcessGone={() => onEvent({ type: 'error' })}
    allowFileAccess={false}
    javaScriptCanOpenWindowsAutomatically={false}
    mixedContentMode="never"
    setSupportMultipleWindows={false}
    scrollEnabled={false}
    nestedScrollEnabled
    bounces={false}
  />
})

const styles = StyleSheet.create({ map: { backgroundColor: '#173029' } })
