import { memo, useEffect, useRef } from 'react'
import { campusMapHTML, encodeMapState, readMapEvent, type CampusMapProps } from './map-bridge'

export const CampusMap = memo(function CampusMap({ state, onEvent, interactive }: CampusMapProps) {
  const frame = useRef<HTMLIFrameElement>(null)
  const latest = useRef(state)

  useEffect(() => {
    latest.current = state
    frame.current?.contentWindow?.postMessage(encodeMapState(state), '*')
  }, [state])

  useEffect(() => {
    function receive(event: MessageEvent) {
      const viewer = frame.current?.contentWindow
      if (!viewer || event.source !== viewer) return
      const message = readMapEvent(event.data)
      if (!message) return
      if (message.type === 'ready') viewer.postMessage(encodeMapState(latest.current), '*')
      onEvent(message)
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [onEvent])

  return <iframe
    ref={frame}
    title="Çiftlikköy kampüsü etkileşimli haritası"
    sandbox="allow-scripts"
    tabIndex={interactive ? 0 : -1}
    srcDoc={campusMapHTML}
    style={{ border: 0, display: 'block', width: '100%', height: '100%', background: '#173029' }}
  />
})
