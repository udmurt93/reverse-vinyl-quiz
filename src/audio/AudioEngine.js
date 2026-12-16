/**
 * AudioEngine — единственная точка Web Audio API в проекте.
 * Весь звук: реверс и оригинал отрывков, скретч, игла, анализатор и fallback-синтез.
 * AudioContext создаётся только внутри unlock() по жесту пользователя.
 */

const CACHE_LIMIT = 4
const REVERSE_SNIPPET_SECONDS = 8
const FORWARD_SNIPPET_SECONDS = 15
const FALLBACK_FORWARD_SECONDS = 15
const MASTER_LEVEL = 0.9
const VOLUME_RAMP_SECONDS = 0.12
const FFT_SIZE = 1024
const SMOOTHING_TIME_CONSTANT = 0.82
const TABLE_SIZE = 2048
const TABLE_MASK = TABLE_SIZE - 1
const TWO_PI = Math.PI * 2

// ---------------------------------------------------------------------------
// Fallback-синтезатор: 7 разных узнаваемых фраз (без внешних файлов)
// ---------------------------------------------------------------------------

const FALLBACK_PATTERNS = [
  {
    bpm: 100,
    timbre: 0,
    melody: [[69, 1], [72, 1], [71, 0.5], [69, 0.5], [67, 1], [64, 1], [67, 1], [69, 2]],
    bass: [[45, 2], [45, 2], [48, 2], [43, 2]],
  },
  {
    bpm: 116,
    timbre: 1,
    melody: [[74, 0.5], [74, 0.5], [77, 1], [76, 0.5], [74, 0.5], [72, 1], [69, 1], [72, 1], [74, 2]],
    bass: [[38, 2], [38, 1], [41, 1], [43, 2], [36, 2]],
  },
  {
    bpm: 84,
    timbre: 2,
    melody: [[67, 1.5], [72, 0.5], [76, 2], [74, 1], [72, 1], [71, 1], [72, 1]],
    bass: [[48, 2], [45, 2], [41, 2], [43, 2]],
  },
  {
    bpm: 122,
    timbre: 1,
    melody: [[66, 0.5], [69, 0.5], [71, 1], [69, 0.5], [66, 0.5], [64, 1], [66, 1], [69, 1], [71, 1.5], [69, 0.5]],
    bass: [[47, 2], [47, 1], [42, 1], [44, 2], [40, 2]],
  },
  {
    bpm: 132,
    timbre: 0,
    melody: [[64, 0.5], [64, 0.5], [67, 1], [66, 0.5], [64, 0.5], [62, 1], [59, 1], [62, 1], [64, 2]],
    bass: [[40, 2], [40, 2], [43, 2], [38, 2]],
  },
  {
    bpm: 110,
    timbre: 2,
    melody: [[72, 1], [77, 1], [76, 0.5], [74, 0.5], [72, 1], [69, 1], [72, 1], [74, 2]],
    bass: [[41, 2], [41, 1], [48, 1], [45, 2], [43, 2]],
  },
  {
    bpm: 92,
    timbre: 1,
    melody: [[70, 1], [74, 1], [72, 0.5], [70, 0.5], [67, 1], [65, 1], [67, 1], [70, 2]],
    bass: [[43, 2], [43, 2], [39, 2], [41, 2]],
  },
]

const TIMBRE_TABLES = [
  buildTimbreTable([[1, 1], [2, 0.35], [3, 0.16]]),
  buildTimbreTable([[1, 1], [2, 0.5], [3, 0.3], [4, 0.14]]),
  buildTimbreTable([[1, 1], [2, 0.2], [3, 0.35], [5, 0.12]]),
]
const BASS_TABLE = buildTimbreTable([[1, 1], [2, 0.25], [3, 0.08]])

function buildTimbreTable(recipe) {
  const table = new Float32Array(TABLE_SIZE)
  let peak = 0
  for (let i = 0; i < TABLE_SIZE; i++) {
    let sample = 0
    for (const [harmonic, amp] of recipe) {
      sample += amp * Math.sin((TWO_PI * harmonic * i) / TABLE_SIZE)
    }
    table[i] = sample
    const magnitude = Math.abs(sample)
    if (magnitude > peak) peak = magnitude
  }
  if (peak > 0) {
    for (let i = 0; i < TABLE_SIZE; i++) table[i] /= peak
  }
  return table
}

function addTone(data, sampleRate, midi, startSec, durationSec, amp, table) {
  const start = Math.floor(startSec * sampleRate)
  if (start >= data.length) return
  const total = Math.min(data.length - start, Math.max(1, Math.floor(durationSec * sampleRate)))
  const freq = 440 * 2 ** ((midi - 69) / 12)
  const increment = freq / sampleRate
  const attack = Math.min(Math.floor(sampleRate * 0.012), total)
  const release = Math.min(Math.floor(sampleRate * 0.07), total)
  let phase = 0

  for (let i = 0; i < total; i++) {
    let envelope = 1
    if (i < attack) envelope = i / attack
    else if (i >= total - release) envelope = (total - i) / release
    envelope *= 1 - 0.25 * (i / total)

    const pos = phase * TABLE_SIZE
    const idx = pos | 0
    const frac = pos - idx
    const a = table[idx & TABLE_MASK]
    const b = table[(idx + 1) & TABLE_MASK]
    data[start + i] += (a + (b - a) * frac) * envelope * amp

    phase += increment
    if (phase >= 1) phase -= 1
  }
}

function synthesizeFallback(ctx, roundIndex) {
  const pattern = FALLBACK_PATTERNS[roundIndex % FALLBACK_PATTERNS.length]
  const sampleRate = ctx.sampleRate
  const durationSec = FALLBACK_FORWARD_SECONDS
  const buffer = ctx.createBuffer(1, Math.max(1, Math.ceil(durationSec * sampleRate)), sampleRate)
  const data = buffer.getChannelData(0)
  const step = 60 / pattern.bpm
  const leadTable = TIMBRE_TABLES[pattern.timbre] ?? TIMBRE_TABLES[0]

  const scheduleLine = (notes, table, amp, gate) => {
    let cursor = 0
    while (cursor < durationSec - 0.05) {
      for (const [midi, beats] of notes) {
        const noteStart = cursor
        const noteLength = beats * step
        cursor += noteLength
        if (noteStart >= durationSec) break
        addTone(data, sampleRate, midi, noteStart, noteLength * gate, amp, table)
      }
    }
  }

  scheduleLine(pattern.bass, BASS_TABLE, 0.34, 0.85)
  scheduleLine(pattern.melody, leadTable, 0.3, 0.9)

  let peak = 0
  for (let i = 0; i < data.length; i++) {
    const magnitude = Math.abs(data[i])
    if (magnitude > peak) peak = magnitude
  }
  if (peak > 0) {
    const scale = 0.82 / peak
    for (let i = 0; i < data.length; i++) data[i] *= scale
  }

  // Короткие фейды по краям буфера, чтобы не было щелчков.
  const edge = Math.min(Math.floor(sampleRate * 0.008), data.length >> 1)
  for (let i = 0; i < edge; i++) {
    const k = i / edge
    data[i] *= k
    data[data.length - 1 - i] *= k
  }

  return buffer
}

function resolveRoundIndex(track) {
  const match = /(\d+)/.exec(String(track?.id ?? ''))
  if (match) return (Math.max(1, Number(match[1])) - 1) % FALLBACK_PATTERNS.length
  const source = String(track?.id ?? track?.title ?? '0')
  let hash = 0
  for (let i = 0; i < source.length; i++) hash = (hash * 31 + source.charCodeAt(i)) >>> 0
  return hash % FALLBACK_PATTERNS.length
}

// ---------------------------------------------------------------------------
// Буферные утилиты (программная инверсия, без playbackRate = -1)
// ---------------------------------------------------------------------------

function sliceBuffer(ctx, buffer, startSec, lengthSec) {
  const sampleRate = buffer.sampleRate
  const startSample = Math.max(0, Math.min(buffer.length - 1, Math.floor(startSec * sampleRate)))
  const length = Math.max(
    1,
    Math.min(buffer.length - startSample, Math.max(1, Math.floor(lengthSec * sampleRate))),
  )
  const out = ctx.createBuffer(buffer.numberOfChannels, length, sampleRate)
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch)
    const dst = out.getChannelData(ch)
    for (let i = 0; i < length; i++) dst[i] = src[startSample + i]
  }
  return out
}

function reverseBuffer(ctx, buffer) {
  const out = ctx.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate)
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch)
    const dst = out.getChannelData(ch)
    for (let i = 0, j = src.length - 1; i < src.length; i++, j--) dst[i] = src[j]
  }
  return out
}

function resolveHookStart(duration, hookAt) {
  const value = Number(hookAt)
  if (Number.isFinite(value) && value > 0 && value < duration - 0.05) return value
  return duration * 0.35
}

function resolveSnippetDuration(track) {
  const value = Number(track?.snippetDuration)
  return Number.isFinite(value) && value > 0 ? value : REVERSE_SNIPPET_SECONDS
}

function createWhiteNoiseBuffer(ctx) {
  const sampleRate = ctx.sampleRate
  const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(sampleRate * 0.5)), sampleRate)
  const data = buffer.getChannelData(0)
  let seed = 0x2f6e2b1
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    data[i] = seed / 0x80000000 - 1
  }
  return buffer
}

function createNeedleBuffer(ctx) {
  const sampleRate = ctx.sampleRate
  const length = Math.max(1, Math.floor(sampleRate * 0.08))
  const buffer = ctx.createBuffer(1, length, sampleRate)
  const data = buffer.getChannelData(0)
  let seed = 0x51f15e
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate
    let sample = 0
    // 2 мс клик
    if (t < 0.002) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const noise = seed / 0x80000000 - 1
      sample += noise * (1 - t / 0.002) * 0.5
    }
    // 80 Гц thump длительностью 60 мс
    if (t < 0.06) {
      sample += Math.sin(TWO_PI * 80 * t) * Math.exp(-t / 0.018) * (1 - t / 0.06) * 0.9
    }
    data[i] = sample
  }
  return buffer
}

// ---------------------------------------------------------------------------

function createAudioEngine() {
  let ctx = null
  let masterGain = null
  let analyser = null
  let timeData = null
  let freqData = null
  let stateChangeHandler = null

  let muted = false
  let volume = 1
  let currentMain = null
  let currentLoad = null
  let playbackToken = 0
  let noiseBuffer = null
  let needleBuffer = null

  const listeners = new Map()
  const cache = new Map()
  const activeVoices = new Set()
  const reportedFallbacks = new Set()

  // --- события -------------------------------------------------------------

  function emit(event, payload) {
    const set = listeners.get(event)
    if (!set || set.size === 0) return
    for (const fn of Array.from(set)) {
      try {
        fn(payload)
      } catch {
        // ошибка подписчика не должна ломать звуковой граф
      }
    }
  }

  function on(event, fn) {
    if (typeof event !== 'string' || typeof fn !== 'function') return () => {}
    let set = listeners.get(event)
    if (!set) {
      set = new Set()
      listeners.set(event, set)
    }
    set.add(fn)
    return () => off(event, fn)
  }

  function off(event, fn) {
    const set = listeners.get(event)
    if (!set) return
    if (typeof fn === 'function') set.delete(fn)
    else set.clear()
    if (set.size === 0) listeners.delete(event)
  }

  function isUnlocked() {
    return Boolean(ctx && ctx.state === 'running')
  }

  function snapshot() {
    return {
      unlocked: isUnlocked(),
      muted,
      volume,
      playing: Boolean(currentMain),
      mode: currentMain ? currentMain.mode : null,
      trackId: currentMain ? currentMain.trackId : null,
      fallback: currentMain ? currentMain.fallback : false,
    }
  }

  function emitState() {
    emit('state', snapshot())
  }

  // --- граф ----------------------------------------------------------------

  function setupGraph() {
    const master = ctx.createGain()
    const node = ctx.createAnalyser()
    node.fftSize = FFT_SIZE
    node.smoothingTimeConstant = SMOOTHING_TIME_CONSTANT
    master.gain.value = muted ? 0 : MASTER_LEVEL * volume
    master.connect(node)
    node.connect(ctx.destination)

    masterGain = master
    analyser = node
    timeData = new Float32Array(node.fftSize)
    freqData = new Uint8Array(node.frequencyBinCount)
  }

  function applyMasterGain(fade = VOLUME_RAMP_SECONDS) {
    if (!ctx || !masterGain) return
    const target = muted ? 0 : MASTER_LEVEL * volume
    const param = masterGain.gain
    const now = ctx.currentTime
    try {
      if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(now)
      else {
        param.cancelScheduledValues(now)
        param.setValueAtTime(param.value, now)
      }
      param.linearRampToValueAtTime(target, now + fade)
    } catch {
      try {
        param.value = target
      } catch {
        // узел уже отключён
      }
    }
  }

  async function unlock() {
    try {
      if (!ctx) {
        const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext
        if (!Ctor) return false
        ctx = new Ctor()
        setupGraph()
        stateChangeHandler = () => emitState()
        if (typeof ctx.addEventListener === 'function') {
          ctx.addEventListener('statechange', stateChangeHandler)
        }
      }
      if (ctx.state !== 'running' && typeof ctx.resume === 'function') {
        await ctx.resume()
      }
      const ok = isUnlocked()
      emitState()
      return ok
    } catch {
      if (ctx && !masterGain) {
        const failed = ctx
        ctx = null
        try {
          const closing = typeof failed.close === 'function' ? failed.close() : null
          if (closing && typeof closing.catch === 'function') closing.catch(() => {})
        } catch {
          // контекст не успел создаться
        }
      }
      return false
    }
  }

  function setMuted(value) {
    const next = Boolean(value)
    if (muted === next) return
    muted = next
    applyMasterGain(VOLUME_RAMP_SECONDS)
    emitState()
  }

  function setVolume(value) {
    const next = Number(value)
    if (!Number.isFinite(next)) return
    volume = Math.min(1, Math.max(0, next))
    applyMasterGain(VOLUME_RAMP_SECONDS)
    emitState()
  }

  // --- голоса --------------------------------------------------------------

  function cleanupVoice(voice) {
    if (!voice || voice.cleaned) return
    voice.cleaned = true
    activeVoices.delete(voice)
    if (currentMain === voice) currentMain = null
    for (const source of voice.sources) {
      try {
        source.onended = null
      } catch {
        // источник уже недоступен
      }
    }
    for (const node of voice.nodes) {
      try {
        node.disconnect()
      } catch {
        // узел уже отключён
      }
    }
    for (const source of voice.sources) {
      try {
        if ('buffer' in source) source.buffer = null
      } catch {
        // не критично для освобождения
      }
    }
  }

  function registerVoice(voice) {
    activeVoices.add(voice)
    const primary = voice.sources[0]
    primary.onended = () => {
      const wasNatural = voice.natural && !voice.stopped
      cleanupVoice(voice)
      if (voice.kind === 'main') {
        if (wasNatural) {
          emit('ended', {
            mode: voice.mode,
            trackId: voice.trackId,
            fallback: voice.fallback,
          })
        }
        emitState()
      }
    }
    return voice
  }

  function stopVoice(voice, fade, natural = false) {
    if (!voice || voice.stopped) return
    voice.stopped = true
    voice.natural = natural
    if (!ctx) return

    const now = ctx.currentTime
    const fadeSeconds = Math.max(0.001, Number.isFinite(fade) ? fade : 0.15)
    for (const gainNode of voice.gains) {
      const param = gainNode.gain
      try {
        if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(now)
        else {
          param.cancelScheduledValues(now)
          param.setValueAtTime(param.value, now)
        }
        param.linearRampToValueAtTime(0.0001, now + fadeSeconds)
      } catch {
        try {
          param.value = 0
        } catch {
          // узел уже отключён
        }
      }
    }
    for (const source of voice.sources) {
      try {
        source.stop(now + fadeSeconds + 0.01)
      } catch {
        // источник уже остановлен
      }
    }
  }

  function stopMain(fade = 0.15) {
    const voice = currentMain
    currentMain = null
    if (!voice) return false
    stopVoice(voice, fade, false)
    emitState()
    return true
  }

  function stop(options = {}) {
    const { fade = 0.15 } = options || {}
    const fadeSeconds = Math.max(0, Number.isFinite(fade) ? fade : 0.15)
    playbackToken += 1
    abortPendingLoad()
    const hadMain = Boolean(currentMain)
    currentMain = null
    if (ctx) {
      for (const voice of Array.from(activeVoices)) {
        stopVoice(voice, fadeSeconds, false)
      }
    }
    if (hadMain) emitState()
  }

  // --- кэш и загрузка ------------------------------------------------------

  function cacheGet(key) {
    if (!cache.has(key)) return undefined
    const entry = cache.get(key)
    cache.delete(key)
    cache.set(key, entry)
    return entry
  }

  function cachePut(key, entry) {
    if (cache.has(key)) cache.delete(key)
    cache.set(key, entry)
    while (cache.size > CACHE_LIMIT) {
      const oldestKey = cache.keys().next().value
      cache.delete(oldestKey)
    }
    return entry
  }

  function abortPendingLoad() {
    if (!currentLoad) return
    const { controller } = currentLoad
    currentLoad = null
    try {
      controller.abort()
    } catch {
      // запрос уже завершён
    }
  }

  function buildEntryFromDecoded(track, decoded) {
    const start = resolveHookStart(decoded.duration, track.hookAt)
    const snippetDuration = resolveSnippetDuration(track)

    const reverseSnippet = sliceBuffer(ctx, decoded, start, snippetDuration)
    const reversed = reverseBuffer(ctx, reverseSnippet)
    const forward = sliceBuffer(ctx, decoded, start, FORWARD_SNIPPET_SECONDS)

    return { forward, reversed, fallback: false, reason: null }
  }

  function buildFallbackEntry(track, reason) {
    const index = resolveRoundIndex(track)
    const forward = synthesizeFallback(ctx, index)
    const reversedSnippet = sliceBuffer(ctx, forward, 0, REVERSE_SNIPPET_SECONDS)
    const reversed = reverseBuffer(ctx, reversedSnippet)
    return { forward, reversed, fallback: true, reason: reason || 'load-error' }
  }

  async function loadEntry(track, token) {
    const url = track.audio || null
    const key = url || `fallback:${track.id ?? 'unknown'}`
    const cached = cacheGet(key)
    if (cached) return cached

    if (!url) return cachePut(key, buildFallbackEntry(track, 'audio-not-set'))

    const controller = new AbortController()
    currentLoad = { controller, key, token }
    const isCurrent = () => Boolean(currentLoad && currentLoad.controller === controller)

    try {
      const response = await fetch(url, { signal: controller.signal })
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status}`)
        error.engineCode = 'HTTP'
        error.status = response.status
        throw error
      }
      const raw = await response.arrayBuffer()
      if (controller.signal.aborted || token !== playbackToken) return null

      // Копия буфера: decodeAudioData может Detach-нуть исходный ArrayBuffer.
      const decoded = await ctx.decodeAudioData(raw.slice(0))
      if (controller.signal.aborted || token !== playbackToken) return null

      if (isCurrent()) currentLoad = null
      return cachePut(key, buildEntryFromDecoded(track, decoded))
    } catch (error) {
      if (isCurrent()) currentLoad = null
      if (controller.signal.aborted || error?.name === 'AbortError' || token !== playbackToken) {
        return null
      }
      const reason =
        error?.engineCode === 'HTTP'
          ? `http-${error.status}`
          : error?.name === 'EncodingError'
            ? 'decode-error'
            : 'load-error'
      return cachePut(key, buildFallbackEntry(track, reason))
    }
  }

  function notifyFallback(track, entry) {
    const url = track.audio || null
    const key = url || `fallback:${track.id ?? 'unknown'}`
    if (!reportedFallbacks.has(key)) {
      reportedFallbacks.add(key)
      try {
        console.info(
          `[AudioEngine] ${url || 'Аудиофайл'} недоступен (${entry.reason || 'audio-not-set'}) — включена демо-запись (${track.id ?? 'unknown'}).`,
        )
      } catch {
        // console может быть недоступен
      }
    }
    emit('fallback', {
      id: track.id ?? null,
      track,
      url,
      reason: entry.reason || (url ? 'load-error' : 'audio-not-set'),
      fallback: true,
    })
  }

  function startMainPlayback(buffer, track, mode, fallback, options) {
    const source = ctx.createBufferSource()
    source.buffer = buffer
    const gainNode = ctx.createGain()
    source.connect(gainNode)
    gainNode.connect(masterGain)

    const now = ctx.currentTime
    const duration = buffer.duration
    const isForward = mode === 'forward'
    const opts = options || {}

    const requestedIn = Number.isFinite(opts.fadeIn) ? Math.max(0, opts.fadeIn) : 0.02
    const requestedOut = Number.isFinite(opts.fadeOut) ? Math.max(0, opts.fadeOut) : isForward ? 1.5 : 0.03
    const fadeIn = Math.min(requestedIn, duration)
    const maxFadeOut = Math.max(0, duration - fadeIn - 0.01)
    const fadeOut = Math.min(requestedOut, maxFadeOut)

    const param = gainNode.gain
    if (fadeIn > 0) {
      param.setValueAtTime(0.0001, now)
      param.linearRampToValueAtTime(1, now + fadeIn)
    } else {
      param.setValueAtTime(1, now)
    }
    if (fadeOut > 0) {
      const fadeStart = now + duration - fadeOut
      param.setValueAtTime(1, fadeStart)
      param.linearRampToValueAtTime(0.0001, now + duration)
    }

    const voice = {
      kind: 'main',
      mode,
      trackId: track.id ?? null,
      fallback: Boolean(fallback),
      sources: [source],
      gains: [gainNode],
      nodes: [source, gainNode],
      stopped: false,
      natural: true,
      cleaned: false,
    }
    currentMain = voice
    registerVoice(voice)
    source.start(now)
    emitState()
  }

  async function playTrack(track, mode, options) {
    if (!track || typeof track !== 'object' || !isUnlocked()) return false

    const token = ++playbackToken
    abortPendingLoad()
    stopMain(0.03)

    const entry = await loadEntry(track, token)
    if (!entry || token !== playbackToken || !isUnlocked()) return false

    if (entry.fallback) notifyFallback(track, entry)

    const buffer = mode === 'forward' ? entry.forward : entry.reversed
    if (!buffer) return false

    startMainPlayback(buffer, track, mode, entry.fallback, options)
    return true
  }

  function playReverse(track, options = {}) {
    return playTrack(track, 'reverse', options)
  }

  function playForward(track, options = {}) {
    return playTrack(track, 'forward', options)
  }

  // --- эффекты (процедурный синтез) ---------------------------------------

  function playScratch() {
    if (!isUnlocked() || !masterGain) return
    if (!noiseBuffer) noiseBuffer = createWhiteNoiseBuffer(ctx)

    const now = ctx.currentTime
    const end = now + 0.5

    const noise = ctx.createBufferSource()
    noise.buffer = noiseBuffer
    const bandpass = ctx.createBiquadFilter()
    bandpass.type = 'bandpass'
    bandpass.Q.value = 1.2
    bandpass.frequency.setValueAtTime(1200, now)
    bandpass.frequency.exponentialRampToValueAtTime(300, end)
    const noiseGain = ctx.createGain()
    noiseGain.gain.setValueAtTime(0.0001, now)
    noiseGain.gain.exponentialRampToValueAtTime(1, now + 0.04)
    noiseGain.gain.exponentialRampToValueAtTime(0.35, now + 0.22)
    noiseGain.gain.exponentialRampToValueAtTime(0.9, now + 0.34)
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, end)
    noise.connect(bandpass)
    bandpass.connect(noiseGain)
    noiseGain.connect(masterGain)

    const chirp = ctx.createOscillator()
    chirp.type = 'triangle'
    chirp.frequency.setValueAtTime(180, now)
    chirp.frequency.exponentialRampToValueAtTime(90, now + 0.11)
    const chirpGain = ctx.createGain()
    chirpGain.gain.setValueAtTime(0.0001, now)
    chirpGain.gain.exponentialRampToValueAtTime(0.18, now + 0.012)
    chirpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12)
    chirp.connect(chirpGain)
    chirpGain.connect(masterGain)

    const voice = {
      kind: 'fx',
      mode: 'scratch',
      sources: [noise, chirp],
      gains: [noiseGain, chirpGain],
      nodes: [noise, bandpass, noiseGain, chirp, chirpGain],
      stopped: false,
      natural: true,
      cleaned: false,
    }
    registerVoice(voice)
    noise.start(now)
    chirp.start(now)
    chirp.stop(now + 0.13)
  }

  function playNeedleDrop() {
    if (!isUnlocked() || !masterGain) return
    if (!needleBuffer) needleBuffer = createNeedleBuffer(ctx)

    const source = ctx.createBufferSource()
    source.buffer = needleBuffer
    const gainNode = ctx.createGain()
    gainNode.gain.value = 0.9
    source.connect(gainNode)
    gainNode.connect(masterGain)

    const voice = {
      kind: 'fx',
      mode: 'needle',
      sources: [source],
      gains: [gainNode],
      nodes: [source, gainNode],
      stopped: false,
      natural: true,
      cleaned: false,
    }
    registerVoice(voice)
    source.start()
  }

  // --- анализатор ----------------------------------------------------------

  function getLevel() {
    if (!analyser || !timeData || activeVoices.size === 0) return 0
    if (typeof analyser.getFloatTimeDomainData !== 'function') return 0
    try {
      analyser.getFloatTimeDomainData(timeData)
    } catch {
      return 0
    }
    let sum = 0
    for (let i = 0; i < timeData.length; i++) sum += timeData[i] * timeData[i]
    const rms = Math.sqrt(sum / timeData.length)
    if (!Number.isFinite(rms) || rms < 0.0001) return 0
    return Math.min(1, rms)
  }

  function getFrequencyData(target) {
    if (!analyser || !freqData || !target || typeof target.length !== 'number') return false
    if (target.length <= 0) return false
    try {
      analyser.getByteFrequencyData(freqData)
    } catch {
      return false
    }
    const limit = freqData.length
    for (let i = 0; i < target.length; i++) {
      target[i] = i < limit ? freqData[i] : 0
    }
    return true
  }

  // --- освобождение ресурсов -----------------------------------------------

  function dispose() {
    playbackToken += 1
    abortPendingLoad()
    currentMain = null
    for (const voice of Array.from(activeVoices)) {
      stopVoice(voice, 0.001, false)
      cleanupVoice(voice)
    }
    activeVoices.clear()
    cache.clear()
    reportedFallbacks.clear()
    listeners.clear()

    if (ctx) {
      if (stateChangeHandler && typeof ctx.removeEventListener === 'function') {
        try {
          ctx.removeEventListener('statechange', stateChangeHandler)
        } catch {
          // слушатель уже снят
        }
      }
      stateChangeHandler = null
      try {
        const closing = typeof ctx.close === 'function' ? ctx.close() : null
        if (closing && typeof closing.catch === 'function') closing.catch(() => {})
      } catch {
        // контекст уже закрыт
      }
    }

    ctx = null
    masterGain = null
    analyser = null
    timeData = null
    freqData = null
    noiseBuffer = null
    needleBuffer = null
    muted = false
    volume = 1
  }

  return {
    unlock,
    isUnlocked,
    setMuted,
    setVolume,
    playReverse,
    playForward,
    playScratch,
    playNeedleDrop,
    stop,
    getLevel,
    getFrequencyData,
    on,
    off,
    dispose,
  }
}

export const audioEngine = createAudioEngine()
