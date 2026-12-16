import { gsap } from '../scroll/scroll.js'

const SVG_NS = 'http://www.w3.org/2000/svg'
const PIVOT = { x: 110, y: 100 }
const MIN_ANGLE = -45
const MAX_ANGLE = 45
const BAR_COUNT = 12
const ANALYSER_BINS = 64
const BAR_MIN_SCALE = 0.06

let meterCounter = 0

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [key, value] of Object.entries(attrs)) {
    if (value != null) node.setAttribute(key, String(value))
  }
  return node
}

function polar(angleDeg, radius) {
  const rad = (angleDeg * Math.PI) / 180
  return {
    x: PIVOT.x + Math.sin(rad) * radius,
    y: PIVOT.y - Math.cos(rad) * radius,
  }
}

function buildMeter(host) {
  meterCounter += 1
  const gradId = `vu-grad-${meterCounter}`
  const radius = 72
  const svg = svgEl('svg', {
    class: 'vu-meter__svg',
    viewBox: '0 0 220 150',
    role: 'presentation',
    focusable: 'false',
  })

  const defs = svgEl('defs')
  const grad = svgEl('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '1', y2: '0' })
  grad.append(
    svgEl('stop', { offset: '0%', 'stop-color': '#B5894C' }),
    svgEl('stop', { offset: '55%', 'stop-color': '#D6B276' }),
    svgEl('stop', { offset: '100%', 'stop-color': '#D65A31' }),
  )
  defs.append(grad)
  svg.append(defs)

  svg.append(
    svgEl('rect', {
      class: 'vu-meter__plate',
      x: 2,
      y: 2,
      width: 216,
      height: 146,
      rx: 2,
    }),
  )

  // Красная зона 0…+3 dB (правый сектор шкалы).
  const redStart = polar(24, radius)
  const redEnd = polar(45, radius)
  svg.append(
    svgEl('path', {
      class: 'vu-meter__redzone',
      d: `M ${redStart.x.toFixed(1)} ${redStart.y.toFixed(1)} A ${radius} ${radius} 0 0 1 ${redEnd.x.toFixed(1)} ${redEnd.y.toFixed(1)}`,
      fill: 'none',
    }),
  )

  const ticks = svgEl('g', { class: 'vu-meter__ticks' })
  for (let i = 0; i <= 14; i += 1) {
    const angle = MIN_ANGLE + ((MAX_ANGLE - MIN_ANGLE) * i) / 14
    const major = i % 2 === 0
    const outer = polar(angle, 66)
    const inner = polar(angle, major ? 55 : 60)
    ticks.append(
      svgEl('line', {
        x1: outer.x.toFixed(1),
        y1: outer.y.toFixed(1),
        x2: inner.x.toFixed(1),
        y2: inner.y.toFixed(1),
        class: major ? 'vu-meter__tick vu-meter__tick--major' : 'vu-meter__tick',
      }),
    )
  }
  svg.append(ticks)

  const labels = [
    { angle: MIN_ANGLE, text: '−20' },
    { angle: -22, text: '−10' },
    { angle: -8, text: '−5' },
    { angle: 10, text: '−3' },
    { angle: 26, text: '0' },
    { angle: MAX_ANGLE, text: '+3' },
  ]
  const labelGroup = svgEl('g', { class: 'vu-meter__labels' })
  for (const item of labels) {
    const pos = polar(item.angle, 52)
    const text = svgEl('text', {
      x: pos.x.toFixed(1),
      y: (pos.y + 3).toFixed(1),
      'text-anchor': 'middle',
      class: 'vu-meter__label',
    })
    text.textContent = item.text
    labelGroup.append(text)
  }
  svg.append(labelGroup)

  const barsGroup = svgEl('g', { class: 'vu-meter__bars' })
  const barWidth = 9
  const gap = 4
  const totalWidth = BAR_COUNT * barWidth + (BAR_COUNT - 1) * gap
  const startX = (220 - totalWidth) / 2
  const barTop = 124
  const barHeight = 18
  const bars = []
  for (let i = 0; i < BAR_COUNT; i += 1) {
    const x = startX + i * (barWidth + gap)
    barsGroup.append(
      svgEl('rect', {
        class: 'vu-meter__bar-track',
        x,
        y: barTop,
        width: barWidth,
        height: barHeight,
        rx: 0.5,
      }),
    )
    const bar = svgEl('rect', {
      class: 'vu-meter__bar',
      x,
      y: barTop,
      width: barWidth,
      height: barHeight,
      rx: 0.5,
      fill: `url(#${gradId})`,
    })
    bar.style.transform = `scaleY(${BAR_MIN_SCALE})`
    bars.push(bar)
    barsGroup.append(bar)
  }
  svg.append(barsGroup)

  const needle = svgEl('g', { class: 'vu-meter__needle' })
  needle.append(
    svgEl('line', {
      x1: PIVOT.x,
      y1: PIVOT.y,
      x2: PIVOT.x,
      y2: 26,
      class: 'vu-meter__needle-line',
    }),
    svgEl('circle', { cx: PIVOT.x, cy: PIVOT.y + 13, r: 5, class: 'vu-meter__counterweight' }),
    svgEl('circle', { cx: PIVOT.x, cy: PIVOT.y, r: 7, class: 'vu-meter__hub' }),
    svgEl('circle', { cx: PIVOT.x, cy: PIVOT.y, r: 2, class: 'vu-meter__hub-pin' }),
  )
  needle.style.transform = `rotate(${MIN_ANGLE}deg)`
  svg.append(needle)

  host.append(svg)
  return { svg, needle, bars }
}

/** Стрелочный VU-метр + 12-сегментный спектр. */
export function initVuMeter(el, { audio } = {}) {
  if (!el) return { start() {}, stop() {}, reset() {}, destroy() {} }

  const { svg, needle, bars } = buildMeter(el)
  const rawFreq = new Uint8Array(ANALYSER_BINS)
  const barValues = new Float32Array(BAR_COUNT)

  let destroyed = false
  let active = false
  let visible = true
  let playing = false
  let rafId = null
  let lastTime = 0
  let frame = 0
  let smoothed = 0
  let currentAngle = MIN_ANGLE
  let decayTween = null

  function applyNeedle(angle) {
    currentAngle = angle
    needle.style.transform = `rotate(${angle}deg)`
  }

  function killDecay() {
    if (decayTween) {
      decayTween.kill()
      decayTween = null
    }
  }

  function decayToRest() {
    killDecay()
    const from = currentAngle
    if (Math.abs(from - MIN_ANGLE) < 0.1) {
      applyNeedle(MIN_ANGLE)
    } else {
      const state = { angle: from }
      decayTween = gsap.to(state, {
        angle: MIN_ANGLE,
        duration: 0.8,
        ease: 'power2.out',
        onUpdate: () => applyNeedle(state.angle),
        onComplete: () => {
          decayTween = null
        },
      })
    }
    for (let i = 0; i < bars.length; i += 1) {
      barValues[i] = 0
      bars[i].style.transform = `scaleY(${BAR_MIN_SCALE})`
    }
  }

  function shouldRun() {
    return !destroyed && active && visible && playing
  }

  function cancelLoop() {
    if (rafId != null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
  }

  function updateBars() {
    if (!audio || typeof audio.getFrequencyData !== 'function') return
    if (!audio.getFrequencyData(rawFreq)) return
    const span = ANALYSER_BINS / BAR_COUNT
    for (let i = 0; i < BAR_COUNT; i += 1) {
      const from = Math.floor(i * span)
      const to = Math.min(ANALYSER_BINS, Math.floor((i + 1) * span))
      let sum = 0
      for (let j = from; j < to; j += 1) sum += rawFreq[j]
      const value = to > from ? sum / (to - from) / 255 : 0
      const shaped = Math.pow(value, 1.25)
      // Быстрая атака, мягкий спад.
      const prev = barValues[i]
      const next = shaped > prev ? shaped : prev * 0.78 + shaped * 0.22
      barValues[i] = next
      bars[i].style.transform = `scaleY(${Math.max(BAR_MIN_SCALE, next).toFixed(3)})`
    }
  }

  function tick(now) {
    if (!shouldRun()) {
      rafId = null
      return
    }
    const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 0.016
    lastTime = now

    const level = audio && typeof audio.getLevel === 'function' ? Number(audio.getLevel()) || 0 : 0
    const normalized = Math.min(1, Math.pow(Math.min(1, level * 3.6), 0.68))
    const tau = normalized > smoothed ? 0.08 : 0.25
    smoothed += (normalized - smoothed) * (1 - Math.exp(-dt / tau))

    applyNeedle(MIN_ANGLE + smoothed * (MAX_ANGLE - MIN_ANGLE))

    frame += 1
    if (frame % 2 === 0) updateBars()

    rafId = requestAnimationFrame(tick)
  }

  function startLoop() {
    if (rafId != null) return
    killDecay()
    lastTime = 0
    rafId = requestAnimationFrame(tick)
  }

  function stopLoop() {
    cancelLoop()
    lastTime = 0
  }

  function sync() {
    if (shouldRun()) startLoop()
    else {
      stopLoop()
      if (!playing) {
        smoothed = 0
        decayToRest()
      }
    }
  }

  function start() {
    if (destroyed) return
    active = true
    sync()
  }

  function stop() {
    if (destroyed) return
    active = false
    playing = false
    sync()
  }

  function reset() {
    if (destroyed) return
    active = false
    playing = false
    stopLoop()
    killDecay()
    smoothed = 0
    frame = 0
    applyNeedle(MIN_ANGLE)
    for (let i = 0; i < bars.length; i += 1) {
      barValues[i] = 0
      bars[i].style.transform = `scaleY(${BAR_MIN_SCALE})`
    }
  }

  let offState = () => {}
  let observer = null

  if (audio && typeof audio.on === 'function') {
    offState = audio.on('state', (snapshot) => {
      if (destroyed) return
      const nextPlaying = Boolean(snapshot && snapshot.playing)
      if (nextPlaying === playing) return
      playing = nextPlaying
      if (!playing) smoothed = 0
      sync()
    })
  }

  if (typeof IntersectionObserver === 'function') {
    observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (!entry) return
        visible = entry.isIntersecting
        sync()
      },
      { rootMargin: '80px 0px', threshold: 0.01 },
    )
    observer.observe(el)
  }

  // Начальное состояние покоя.
  applyNeedle(MIN_ANGLE)

  function destroy() {
    if (destroyed) return
    destroyed = true
    stopLoop()
    killDecay()
    if (observer) observer.disconnect()
    observer = null
    if (typeof offState === 'function') offState()
    offState = () => {}
    if (svg && svg.parentNode === el) el.removeChild(svg)
  }

  return { start, stop, reset, destroy }
}
