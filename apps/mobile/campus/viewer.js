(() => {
  'use strict'

  const { bounds, terrain, features, facilities, landmarks } = JSON.parse(document.getElementById('campus-data').textContent)
  const container = document.getElementById('map')
  const namespace = 'zemin-campus'
  const empty = { type: 'FeatureCollection', features: [] }
  const palette = {
    water: '#315e5c',
    green: '#2b4738',
    campus: '#223c31',
    road: '#64796c',
    'main-road': '#839286',
    path: '#7c8d76',
    building: '#9aa596',
    stadium: '#695843',
    pitch: '#698456',
    track: '#ac735d',
    route: '#e3ef96',
    base: '#173029',
  }

  let engine
  let state = { offers: [], selected: null, visible: facilities.map(place => place.id), route: [], startName: '', headerHeight: 155, selectionHeight: 0, mode: '3d', camera: { id: 0, type: 'overview' }, reduced: true }
  let processedCamera = -1
  const markerButtons = new Map()
  // How far the camera may travel. Phones are portrait: fitting the whole campus width shows ~5 km of
  // height, so the box is taller than the campus to leave room to pan up and down.
  const mapExtent = [[34.506, 36.749], [34.552, 36.824]]
  const terrainOptions = { source: 'elevation', exaggeration: 1 }

  function send(type, extra = {}) {
    const message = JSON.stringify({ namespace, type, ...extra })
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(message)
    else if (parent !== window) parent.postMessage(message, '*')
  }

  function pointButton(place) {
    const element = document.createElement('button')
    element.type = 'button'
    element.className = 'map-point'
    element.setAttribute('aria-label', place.name)
    element.append(document.createElement('span'))
    element.addEventListener('click', event => {
      event.stopPropagation()
      send('select', { id: place.id })
    })
    markerButtons.set(place.id, element)
    return element
  }

  function syncOffers(next, markers, mount) {
    const ids = new Set(next.offers.map(offer => offer.id))
    for (const [id, marker] of markers) {
      if (!ids.has(id)) {
        marker.remove()
        markers.delete(id)
      }
    }
    for (const offer of next.offers) {
      let marker = markers.get(offer.id)
      if (!marker) {
        const element = document.createElement('button')
        element.type = 'button'
        element.className = 'map-point map-offer'
        const label = document.createElement('small')
        label.textContent = 'Sponsorlu'
        label.setAttribute('aria-hidden', 'true')
        element.append(document.createElement('span'), label)
        element.addEventListener('click', event => {
          event.stopPropagation()
          send('offer', { id: offer.id })
        })
        marker = { element, label, ...mount(element) }
        markers.set(offer.id, marker)
      }
      const active = offer.id === next.selected
      marker.element.setAttribute('aria-label', offer.name + (offer.sponsored ? ' · Sponsorlu' : ''))
      marker.element.setAttribute('aria-pressed', String(active))
      marker.element.style.zIndex = active ? '3' : offer.sponsored ? '2' : '1'
      // With many businesses the labels piled up over the map. Sponsored markers keep an outline; the word
      // shows on the selected one and in the selection card below the map.
      marker.label.hidden = !(offer.sponsored && active)
      marker.element.classList.toggle('sponsored', offer.sponsored)
      if (!marker.coordinate || marker.coordinate[0] !== offer.coordinate[0] || marker.coordinate[1] !== offer.coordinate[1]) {
        marker.coordinate = offer.coordinate
        marker.move?.(offer.coordinate)
      }
    }
  }

  function originMarker() {
    const element = document.createElement('div')
    element.className = 'map-route-origin'
    element.setAttribute('aria-hidden', 'true')
    return element
  }

  function apply(next) {
    container.style.setProperty('--campus-toolbar-offset', (next.headerHeight + 22) + 'px')
    state = next
    if (!engine) return
    for (const [id, marker] of markerButtons) {
      const active = id === state.selected
      marker.hidden = !active && !state.visible.includes(id)
      marker.setAttribute('aria-pressed', String(active))
      marker.style.zIndex = active ? '2' : ''
    }
    engine.update(state)
    if (state.camera.id !== processedCamera) {
      processedCamera = state.camera.id
      engine.move(state)
    }
  }

  function cameraPadding() {
    const compact = container.clientWidth < 620
    const height = container.clientHeight
    return {
      top: Math.min(state.headerHeight + 25, Math.ceil(height * (compact ? .39 : .28))),
      bottom: Math.min(state.selected ? Math.max(105, 52 + state.selectionHeight) : 58, Math.ceil(height * .3)),
      left: compact ? 23 : 55,
      right: compact ? 54 : 70,
    }
  }

  function receive(event) {
    if (event.source !== parent && event.source !== window && event.source !== null) return
    if (typeof event.data !== 'string') return
    try {
      const message = JSON.parse(event.data)
      if (message.namespace === namespace && message.type === 'sync') apply(message.state)
    } catch {
      // The embed accepts only its own message format.
    }
  }

  window.addEventListener('message', receive)
  document.addEventListener('message', receive)

  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') send('dismiss')
  })

  function viewport(points) {
    return [[Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1]))],
      [Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))]]
  }

  function localMap() {
    maplibregl.addProtocol('campus-dem', async ({ url }) => {
      const encoded = terrain[url.slice('campus-dem://'.length)]
      if (!encoded) throw new Error('Elevation tile outside the campus package')
      return { data: Uint8Array.from(atob(encoded), character => character.charCodeAt(0)).buffer }
    })
    const kind = value => ['==', ['get', 'kind'], value]
    const fill = (id, kindName, paint = {}) => ({
      id, type: 'fill', source: 'campus', filter: kind(kindName),
      paint: { 'fill-color': palette[kindName], ...paint },
    })
    const line = (id, kindName, width, opacity = 1) => ({
      id, type: 'line', source: 'campus', filter: kind(kindName),
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-width': width, 'line-color': palette[kindName], 'line-opacity': opacity },
    })
    const scaleWidth = (wide, narrow) => ['interpolate', ['linear'], ['zoom'], 13, narrow, 17, wide]
    const demSource = {
      type: 'raster-dem',
      tiles: ['campus-dem://{z}/{x}/{y}'],
      tileSize: 256,
      minzoom: 13,
      maxzoom: 13,
      encoding: 'terrarium',
      bounds: [34.497071, 36.738885, 34.58496, 36.809283],
    }
    const map = new maplibregl.Map({
      container,
      bounds,
      fitBoundsOptions: { padding: 34, duration: 0 },
      minZoom: 12,
      maxZoom: 19,
      maxPitch: 65,
      maxBounds: mapExtent,
      attributionControl: false,
      scrollZoom: false,
      fadeDuration: 0,
      refreshExpiredTiles: false,
      style: {
        version: 8,
        light: { anchor: 'viewport', color: '#eff7e5', intensity: .48, position: [1.4, 225, 32] },
        sources: {
          campus: { type: 'geojson', data: features, attribution: '© OpenStreetMap contributors' },
          route: { type: 'geojson', data: empty },
          elevation: demSource,
          shade: { ...demSource },
        },
        layers: [
          { id: 'base', type: 'background', paint: { 'background-color': palette.base } },
          fill('campus', 'campus'),
          fill('green', 'green'),
          fill('water', 'water'),
          { id: 'relief', type: 'hillshade', source: 'shade', paint: {
            'hillshade-illumination-anchor': 'map',
            'hillshade-illumination-direction': 315,
            'hillshade-exaggeration': .35,
            'hillshade-shadow-color': '#071b17',
            'hillshade-highlight-color': '#7d9b75',
            'hillshade-accent-color': '#142a21',
          } },
          { id: 'boundary', type: 'line', source: 'campus', filter: kind('campus'),
            paint: { 'line-color': '#8a9c81', 'line-width': 1.2, 'line-opacity': .9, 'line-dasharray': [3, 3] } },
          line('paths', 'path', scaleWidth(2.1, .65), .78),
          line('roads', 'road', scaleWidth(3.2, .8), .8),
          line('main-roads', 'main-road', scaleWidth(5.2, 1.1), .85),
          fill('stadium', 'stadium', { 'fill-outline-color': '#bb9077' }),
          fill('pitches', 'pitch', {
            'fill-color': ['match', ['get', 'sport'], 'tennis', '#b07f65', 'basketball', '#8c9480', palette.pitch],
            'fill-outline-color': '#d2dbc1',
          }),
          { id: 'running-track', type: 'line', source: 'campus', filter: kind('track'),
            paint: { 'line-width': scaleWidth(2, .8), 'line-color': palette.track } },
          fill('footprints', 'building', { 'fill-outline-color': '#5f7468' }),
          { id: 'buildings', type: 'fill-extrusion', source: 'campus', filter: kind('building'),
            paint: { 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-color': '#aab8a6' } },
          { id: 'route-case', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-width': 8, 'line-color': '#173029' } },
          { id: 'route-line', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' },
            paint: { 'line-width': 4, 'line-color': palette.route } },
        ],
      },
    })

    const fallbackTimer = setTimeout(fallback, 6500)
    function fallback() {
      clearTimeout(fallbackTimer)
      map.remove()
      markerButtons.clear()
      container.replaceChildren()
      setEngine(canvasMap(), '2d')
    }
    map.on('webglcontextlost', fallback)

    // maxBounds stops zooming out once the screen fills the box on one axis, which locks panning on that
    // axis. Keep the furthest zoom a little inside that point so the map can move in every direction.
    const mercator = ([lng, lat]) => [(lng + 180) / 360, (1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2]
    const zoomFloor = () => {
      const { clientWidth: width, clientHeight: height } = map.getContainer()
      if (!width || !height) return
      const [west, north] = mercator([mapExtent[0][0], mapExtent[1][1]])
      const [east, south] = mercator([mapExtent[1][0], mapExtent[0][1]])
      const cover = Math.max(Math.log2(width / (512 * (east - west))), Math.log2(height / (512 * (south - north))))
      map.setMinZoom(Math.max(12, cover + .3))
    }
    zoomFloor()
    map.on('resize', zoomFloor)

    map.once('load', () => {
      clearTimeout(fallbackTimer)
      const compass = document.createElement('button')
      compass.type = 'button'
      compass.className = 'map-compass'
      compass.setAttribute('aria-label', 'Haritayı kuzeye döndür')
      const needle = document.createElement('span')
      compass.append(needle, 'K')
      compass.addEventListener('click', () => map.resetNorth({ duration: state.reduced ? 0 : 250 }))
      function rotateCompass() { needle.style.transform = 'rotate(' + (-map.getBearing()) + 'deg)' }
      map.on('rotate', rotateCompass)
      container.append(compass)
      rotateCompass()
      for (const place of facilities) {
        new maplibregl.Marker({ element: pointButton(place), pitchAlignment: 'viewport' })
          .setLngLat(place.coordinate).addTo(map)
      }
      const labels = landmarks.map(place => {
        const element = document.createElement('div')
        element.className = 'map-landmark'
        element.setAttribute('aria-hidden', 'true')
        element.textContent = place.name
        new maplibregl.Marker({ element, anchor: 'bottom', offset: [0, -7] }).setLngLat(place.coordinate).addTo(map)
        return element
      })
      function updateLabels() {
        for (const label of labels) label.hidden = state.route.length >= 2 || map.getZoom() < 15.25
      }
      map.on('zoom', updateLabels)
      updateLabels()

      const startMarker = new maplibregl.Marker({ element: originMarker() })
      const offers = new Map()
      function mountOffer(element) {
        const marker = new maplibregl.Marker({ element, pitchAlignment: 'viewport' })
        return {
          move: coordinate => marker.setLngLat(coordinate).addTo(map),
          remove: () => marker.remove(),
        }
      }
      let lastRoute = ''
      let lastMode
      setEngine({
        update(next) {
          if (next.mode !== lastMode) {
            map.setLayoutProperty('buildings', 'visibility', next.mode === '3d' ? 'visible' : 'none')
            map.setTerrain(next.mode === '3d' ? terrainOptions : null)
            lastMode = next.mode
          }
          syncOffers(next, offers, mountOffer)
          const signature = next.startName + next.route.join(';')
          if (lastRoute === signature) return
          lastRoute = signature
          const route = next.route
          updateLabels()
          map.getSource('route').setData(route.length < 2 ? empty : {
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: route },
          })
          if (route.length < 2) startMarker.remove()
          else {
            startMarker.getElement().dataset.label = next.startName
            startMarker.setLngLat(route[0]).addTo(map)
          }
        },
        move(next) {
          const { camera, mode, reduced, route } = next
          const duration = reduced ? 0 : 280
          const pitch = mode === '3d' ? 49 : 0
          const bearing = mode === '3d' ? -15 : 0
          const padding = cameraPadding()
          if (camera.type === 'overview') {
            map.fitBounds(bounds, { pitch, bearing, padding, duration, maxZoom: 16 })
          } else if (camera.type === 'route' && route.length >= 2) {
            map.fitBounds(viewport(route), { pitch, bearing, padding, duration, maxZoom: 17.2 })
          } else if (camera.type === 'focus') {
            const place = facilities.find(item => item.id === next.selected) ?? next.offers.find(item => item.id === next.selected)
            if (place) map.easeTo({ center: place.coordinate, zoom: 16.7, pitch, bearing, duration,
              offset: [(padding.left - padding.right) / 2, (padding.top - padding.bottom) / 2] })
          } else if (camera.type === 'perspective') {
            map.easeTo({ pitch, bearing, duration })
          } else if (camera.type === 'zoom-in' || camera.type === 'zoom-out') {
            map.easeTo({ zoom: map.getZoom() + (camera.type === 'zoom-in' ? 1 : -1), duration })
          }
        },
      }, '3d')
    })
  }

  function canvasMap() {
    // Same local geometry stays available when the device cannot start a WebGL context.
    const canvas = document.createElement('canvas')
    canvas.className = 'fallback-map'
    canvas.setAttribute('aria-label', 'Çiftlikköy kampüsü, düz harita')
    canvas.setAttribute('role', 'img')
    container.append(canvas)
    const ctx = canvas.getContext('2d')
    const cosine = Math.cos(36.786 * Math.PI / 180)
    const baseCenter = [(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2]
    let center = baseCenter
    let scale = 1
    let span = bounds
    let fitOnResize = true
    let route = []
    const pins = facilities.map(place => {
      const element = pointButton(place)
      element.classList.add('fallback-marker')
      container.append(element)
      return { ...place, element }
    })
    const offers = new Map()
    function mountOffer(element) {
      element.classList.add('fallback-marker')
      container.append(element)
      return { remove: () => element.remove() }
    }
    const origin = originMarker()
    origin.classList.add('fallback-marker')
    container.append(origin)
    const ordered = ['campus', 'green', 'water', 'path', 'road', 'main-road', 'stadium', 'pitch', 'track', 'building']
    const layers = ordered.flatMap(kind => features.features.filter(feature => feature.properties.kind === kind))

    function project(point) {
      const padding = cameraPadding()
      return [(canvas.clientWidth + padding.left - padding.right) / 2 + (point[0] - center[0]) * scale * cosine,
        (canvas.clientHeight + padding.top - padding.bottom) / 2 - (point[1] - center[1]) * scale]
    }

    function path(points) {
      ctx.beginPath()
      points.forEach((point, index) => {
        const [x, y] = project(point)
        if (index === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      })
    }

    function render() {
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      if (canvas.width !== width * ratio || canvas.height !== height * ratio) {
        canvas.width = width * ratio
        canvas.height = height * ratio
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.fillStyle = palette.base
      ctx.fillRect(0, 0, width, height)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      for (const { geometry, properties } of layers) {
        const { kind, sport } = properties
        const paint = kind === 'pitch' && sport === 'tennis' ? '#b07f65' : palette[kind]
        if (geometry.type === 'Polygon') {
          path(geometry.coordinates[0])
          if (kind !== 'track') {
            ctx.fillStyle = paint
            ctx.fill()
          }
          if (kind === 'campus' || kind === 'track') {
            ctx.strokeStyle = kind === 'campus' ? '#8a9c81' : palette.track
            ctx.setLineDash(kind === 'campus' ? [4, 4] : [])
            ctx.lineWidth = 1
            ctx.stroke()
            ctx.setLineDash([])
          }
        } else {
          path(geometry.coordinates)
          ctx.strokeStyle = paint
          ctx.lineWidth = kind === 'main-road' ? 2 : 1
          ctx.stroke()
        }
      }
      if (route.length >= 2) {
        path(route)
        ctx.strokeStyle = palette.base
        ctx.lineWidth = 7
        ctx.stroke()
        ctx.strokeStyle = palette.route
        ctx.lineWidth = 4
        ctx.stroke()
      }
      const markers = [...pins, ...offers.values()]
      if (route.length >= 2) markers.push({ element: origin, coordinate: route[0] })
      origin.hidden = route.length < 2
      for (const pin of markers) {
        const [x, y] = project(pin.coordinate)
        pin.element.style.left = x + 'px'
        pin.element.style.top = y + 'px'
        pin.element.style.transform = 'translate(-50%, -50%)'
      }
    }

    function fit(rectangle, max = 125000) {
      span = rectangle
      fitOnResize = true
      center = [(rectangle[0][0] + rectangle[1][0]) / 2, (rectangle[0][1] + rectangle[1][1]) / 2]
      scale = Math.min(max,
        Math.max(1, canvas.clientWidth - 84) / ((rectangle[1][0] - rectangle[0][0]) * cosine),
        Math.max(1, canvas.clientHeight - 132) / (rectangle[1][1] - rectangle[0][1]))
    }

    function zoom(factor) {
      fitOnResize = false
      scale = Math.max(6500, Math.min(240000, scale * factor))
      render()
    }

    let drag
    canvas.addEventListener('pointerdown', event => {
      drag = { x: event.clientX, y: event.clientY }
      canvas.setPointerCapture(event.pointerId)
    })
    canvas.addEventListener('pointermove', event => {
      if (!drag) return
      fitOnResize = false
      center = [
        Math.max(mapExtent[0][0], Math.min(mapExtent[1][0], center[0] - (event.clientX - drag.x) / (scale * cosine))),
        Math.max(mapExtent[0][1], Math.min(mapExtent[1][1], center[1] + (event.clientY - drag.y) / scale)),
      ]
      drag = { x: event.clientX, y: event.clientY }
      render()
    })
    canvas.addEventListener('lostpointercapture', () => { drag = null })
    new ResizeObserver(() => {
      if (fitOnResize) fit(span)
      render()
    }).observe(container)

    return {
      update(next) {
        syncOffers(next, offers, mountOffer)
        route = next.route
        origin.dataset.label = next.startName
        render()
      },
      move(next) {
        const type = next.camera.type
        if (type === 'overview') fit(bounds)
        else if (type === 'route' && route.length >= 2) fit(viewport(route))
        else if (type === 'focus') {
          const place = facilities.find(item => item.id === next.selected) ?? next.offers.find(item => item.id === next.selected)
          if (place) {
            fitOnResize = false
            center = place.coordinate
            scale = 105000
          }
        } else if (type === 'zoom-in') zoom(1.7)
        else if (type === 'zoom-out') zoom(1 / 1.7)
        render()
      },
    }
  }

  function setEngine(next, mode) {
    engine = next
    processedCamera = -1
    apply(state)
    send('ready', { mode })
  }

  try {
    localMap()
  } catch {
    container.replaceChildren()
    setEngine(canvasMap(), '2d')
  }
})()
