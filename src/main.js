import './style.css'
import { tracks as trackBank } from './data/tracks.js'
import { tiers } from './data/results.js'
import { audioEngine } from './audio/AudioEngine.js'
import { gsap, ScrollTrigger, lenis, scrollToId } from './scroll/scroll.js'
import { renderRounds } from './quiz/rounds.js'
import { createQuizState } from './quiz/state.js'
import { orderTracks } from './quiz/order.js'
import { initHero } from './ui/hero.js'
import { initTurntable } from './ui/turntable.js'
import { initVuMeter } from './ui/vuMeter.js'
import { initAnswers } from './ui/answers.js'
import { initProgressRail } from './ui/progressRail.js'
import { initCertificate } from './ui/certificate.js'
import { prefersReducedMotion } from './ui/dom.js'

const tracks = orderTracks(trackBank)
const total = tracks.length
const root = document.documentElement
root.dataset.motion = prefersReducedMotion() ? 'reduce' : 'ok'

// --- разметка раундов и состояние -------------------------------------------
const roundsRoot = document.querySelector('#rounds')
if (roundsRoot) roundsRoot.innerHTML = renderRounds(tracks)

const state = createQuizState(tracks)
const liveRegion = document.querySelector('#quiz-live')

let destroyed = false
let liveTimer = null
let resettingScroll = false
let resetScrollTimer = null

const autoPlayed = new Array(total).fill(false)
const answerTimelines = new Array(total).fill(null)
const answerSeqs = new Array(total).fill(null)
let activePlayback = null

function announce(text) {
  if (!liveRegion) return
  if (liveTimer) clearTimeout(liveTimer)
  liveRegion.textContent = ''
  liveTimer = setTimeout(() => {
    liveTimer = null
    if (!destroyed) liveRegion.textContent = text
  }, 20)
}

// --- шапка: тумблер звука и первый жест -------------------------------------
const soundToggle = document.querySelector('[data-sound-toggle]')
const soundLabel = document.querySelector('[data-sound-label]')
const soundHint = document.querySelector('[data-sound-hint]')
const headerScoreTotal = document.querySelector('.header-score__total')
if (headerScoreTotal) headerScoreTotal.textContent = `/ ${total}`

const SOUND_VIEWS = {
  locked: { state: 'locked', label: 'ЗВУК ВЫКЛ', hint: 'НАЖМИТЕ', pressed: false },
  off: { state: 'off', label: 'ЗВУК ВЫКЛ', hint: 'НАЖМИТЕ', pressed: false },
  on: { state: 'on', label: 'ЗВУК ВКЛ', hint: '', pressed: true },
}

let soundBusy = false

function applySoundState(snapshot = {}) {
  if (destroyed) return
  const previous = state.get().sound
  const wasUnlocked = previous.unlocked
  const merged = { ...previous, ...snapshot }
  state.setSound({
    unlocked: Boolean(merged.unlocked),
    muted: Boolean(merged.muted),
  })

  const current = state.get().sound
  const view = !current.unlocked
    ? SOUND_VIEWS.locked
    : current.muted
      ? SOUND_VIEWS.off
      : SOUND_VIEWS.on

  if (soundToggle) {
    soundToggle.dataset.soundState = view.state
    soundToggle.setAttribute('aria-pressed', String(view.pressed))
  }
  if (soundLabel) soundLabel.textContent = view.label
  if (soundHint) soundHint.textContent = view.hint

  // Звук только что разблокировали, а активный раунд ждёт первого запуска.
  if (!wasUnlocked && current.unlocked && !current.muted) {
    const index = state.get().activeRound
    if (index != null) {
      setTimeout(() => {
        if (destroyed) return
        const snapshotState = state.get()
        const round = snapshotState.rounds[index]
        if (
          snapshotState.activeRound === index &&
          round &&
          round.chosen == null &&
          !round.revealed &&
          !autoPlayed[index]
        ) {
          startReverse(index)
        }
      }, 140)
    }
  }
}

async function handleSoundToggle() {
  if (soundBusy || destroyed) return
  soundBusy = true
  try {
    if (!audioEngine.isUnlocked()) {
      let ok = false
      try {
        ok = Boolean(await audioEngine.unlock())
      } catch {
        ok = false
      }
      if (destroyed) return
      if (ok) {
        try {
          audioEngine.setMuted(false)
        } catch {
          // звук уже недоступен
        }
        removeFirstGestureListeners()
      }
    } else {
      try {
        audioEngine.setMuted(!state.get().sound.muted)
      } catch {
        // звук уже недоступен
      }
    }
  } finally {
    soundBusy = false
  }
}

const FIRST_GESTURE_EVENTS = ['pointerdown', 'click']
let gesturePending = false

function removeFirstGestureListeners() {
  for (const type of FIRST_GESTURE_EVENTS) {
    document.removeEventListener(type, handleFirstGesture, true)
  }
}

async function handleFirstGesture(event) {
  if (destroyed) return
  // Тумблер звука сам разблокирует контекст и не должен переключить mute.
  if (event?.target instanceof Element && event.target.closest('[data-sound-toggle]')) return
  if (audioEngine.isUnlocked()) {
    removeFirstGestureListeners()
    return
  }
  if (gesturePending) return
  gesturePending = true
  let ok = false
  try {
    ok = Boolean(await audioEngine.unlock())
  } catch {
    ok = false
  }
  gesturePending = false
  if (!destroyed && ok) removeFirstGestureListeners()
}

for (const type of FIRST_GESTURE_EVENTS) {
  document.addEventListener(type, handleFirstGesture, { capture: true, passive: true })
}

soundToggle?.addEventListener('click', handleSoundToggle)
applySoundState({ unlocked: false, muted: false })

// --- прогресс, рейл, сертификат ---------------------------------------------
let uiContext = null
let progress = null
let certificate = null

uiContext = gsap.context(() => {
  progress = initProgressRail(document.querySelector('[data-progress-rail]'), {
    total,
    mobileEl: document.querySelector('[data-mobile-progress]'),
    scoreEl: document.querySelector('[data-score-value]'),
  })

  certificate = initCertificate(document.querySelector('[data-certificate]'), {
    tiers,
    tracks,
    onReset: () => resetQuiz(),
  })
}, document.body)

// --- герой ------------------------------------------------------------------
const heroEl = document.querySelector('#hero')
const heroTurntable = initTurntable(heroEl?.querySelector('[data-hero-turntable]'), {
  audio: audioEngine,
  roundIndex: 0,
})
const heroVu = initVuMeter(heroEl?.querySelector('[data-hero-vu]'), { audio: audioEngine })
heroVu.start()

const hero = initHero(heroEl, {
  audio: audioEngine,
  onStart: ({ unlocked } = {}) => {
    if (!unlocked) {
      heroTurntable.armUp()
      return
    }
    // Иглу уже уронил initHero (playNeedleDrop), здесь — механика тонарма и винила.
    heroTurntable.armDown({ needle: false })
    heroTurntable.spin('ccw')
    heroVu.start()
  },
})

// --- раунды -----------------------------------------------------------------
const controllers = tracks.map((track, index) => {
  const section = document.querySelector(`#round-${index + 1}`)
  if (!section) return null

  const turntableEl = section.querySelector('[data-turntable]')
  const vuEl = section.querySelector('[data-vu]')
  const answersEl = section.querySelector('.answers')
  const statusEl = section.querySelector('[data-status]')
  const replayBtn = section.querySelector('[data-replay]')
  const replayLabel = section.querySelector('[data-replay-label]')
  const nextBtn = section.querySelector('[data-next]')
  const demoBadge = section.querySelector('[data-demo]')
  const roundScoreEl = section.querySelector('[data-round-score]')

  const turntable = initTurntable(turntableEl, { audio: audioEngine, roundIndex: index })
  const vu = initVuMeter(vuEl, { audio: audioEngine })
  const answers = initAnswers(answersEl, { options: track.options })
  const hintBtn = section.querySelector('[data-hint]')
  const hintLabel = section.querySelector('[data-hint-label]')
  const verdictGroup = section.querySelector('[data-verdict-group]')
  const verdictBtns = Array.from(section.querySelectorAll('[data-verdict-btn]'))

  const onReplay = () => handleReplay(index)
  const onNext = () => handleNext(index)
  const onHint = () => handleHint(index)
  const verdictCleanups = verdictBtns.map((btn) => {
    const onVerdict = () => handleVerdict(index, btn.dataset.verdictBtn === 'correct')
    btn.addEventListener('click', onVerdict)
    return () => btn.removeEventListener('click', onVerdict)
  })
  replayBtn?.addEventListener('click', onReplay)
  nextBtn?.addEventListener('click', onNext)
  hintBtn?.addEventListener('click', onHint)

  return {
    section,
    statusEl,
    replayBtn,
    replayLabel,
    nextBtn,
    demoBadge,
    roundScoreEl,
    hintBtn,
    hintLabel,
    verdictGroup,
    verdictBtns,
    turntable,
    vu,
    answers,
    cleanup() {
      replayBtn?.removeEventListener('click', onReplay)
      nextBtn?.removeEventListener('click', onNext)
      hintBtn?.removeEventListener('click', onHint)
      verdictCleanups.forEach((fn) => fn())
      turntable.destroy()
      vu.destroy()
      answers.destroy()
    },
  }
})

function markHintOpen(index) {
  const c = controllers[index]
  if (!c) return
  if (c.hintBtn) {
    c.hintBtn.disabled = true
    c.hintBtn.dataset.open = 'true'
    c.hintBtn.setAttribute('aria-expanded', 'true')
  }
  if (c.hintLabel) c.hintLabel.textContent = 'Подсказка открыта'
}

function showHint(index, { animate = true, silent = false } = {}) {
  const c = controllers[index]
  if (!c) return false
  const opened = c.answers.show({ animate })
  if (!opened) {
    markHintOpen(index)
    return false
  }
  markHintOpen(index)
  if (!silent) announce(`Раунд ${index + 1}. Варианты ответов открыты.`)
  // Высота панели изменилась — пересчитываем позиции триггеров скролла.
  requestAnimationFrame(() => {
    if (!destroyed) ScrollTrigger.refresh()
  })
  return true
}

function handleHint(index) {
  if (destroyed) return
  const round = state.get().rounds[index]
  if (!round || round.chosen != null) return
  showHint(index)
}

function setVerdictUI(index, correct) {
  const c = controllers[index]
  if (!c) return
  if (c.verdictGroup) c.verdictGroup.dataset.verdict = correct ? 'correct' : 'wrong'
  for (const btn of c.verdictBtns) {
    btn.disabled = true
    if (btn.dataset.verdictBtn === (correct ? 'correct' : 'wrong')) {
      btn.dataset.chosen = 'true'
    }
  }
}

function isRoundCorrect(index, round = state.get().rounds[index]) {
  return Boolean(round && round.chosen != null && round.chosen === tracks[index]?.correctIndex)
}

function setStatus(index, text) {
  const c = controllers[index]
  if (c?.statusEl) c.statusEl.textContent = text
}

function setRoundState(index, value) {
  const c = controllers[index]
  if (!c) return
  c.section.dataset.state = value
}

function updateRoundScores() {
  const score = state.get().score
  for (const c of controllers) {
    if (c?.roundScoreEl) c.roundScoreEl.textContent = `СЧЁТ ${score} / ${total}`
  }
}

function resetRoundScoreText() {
  for (const c of controllers) {
    if (c?.roundScoreEl) c.roundScoreEl.textContent = `СЧЁТ 0 / ${total}`
  }
}

function updateCertificate() {
  if (!certificate) return
  const snapshot = state.get()
  certificate.render({ rounds: snapshot.rounds, score: snapshot.score, date: new Date() })
}

function startReverse(index) {
  if (destroyed) return
  const c = controllers[index]
  const track = tracks[index]
  const round = state.get().rounds[index]
  if (!c || !track || !round || round.chosen != null || round.revealed) return

  // Одновременно звучит только один раунд.
  if (activePlayback && activePlayback.index !== index) {
    const prev = controllers[activePlayback.index]
    activePlayback = null
    audioEngine.stop({ fade: 0.15 })
    prev?.vu.stop()
    prev?.turntable.armUp()
    prev?.turntable.pause()
  }
  if (answerTimelines[index]) {
    answerTimelines[index].kill()
    answerTimelines[index] = null
  }
  if (answerSeqs[index]) {
    answerSeqs[index].cancelled = true
    answerSeqs[index] = null
  }

  state.setActive(index)
  state.setStatus(index, 'reverse')
  progress.setActive(index)
  setRoundState(index, 'reverse')
  delete c.section.dataset.outcome
  setStatus(index, 'СЛУШАЕМ РЕВЕРС…')
  if (c.replayLabel) c.replayLabel.textContent = 'Повторить отрывок'
  if (c.replayBtn) c.replayBtn.disabled = false
  if (c.nextBtn) c.nextBtn.hidden = true

  if (!audioEngine.isUnlocked()) {
    state.setStatus(index, 'idle')
    setRoundState(index, 'idle')
    setStatus(index, 'НАЖМИТЕ, ЧТОБЫ ВКЛЮЧИТЬ ЗВУК')
    announce(`Раунд ${index + 1}. Включите звук, чтобы слушать реверс.`)
    return
  }

  autoPlayed[index] = true
  activePlayback = { index, mode: 'reverse' }
  c.turntable.armDown()
  c.turntable.spin('ccw')
  c.vu.start()
  announce(`Раунд ${index + 1}. Слушаем реверс.`)
  Promise.resolve(audioEngine.playReverse(track, { fadeIn: 0.02, fadeOut: 0.03 })).catch(() => {})
}

function enterRound(index) {
  if (destroyed || resettingScroll) return
  const c = controllers[index]
  const round = state.get().rounds[index]
  if (!c || !round) return

  progress.setActive(index)

  if (round.chosen != null) {
    // Если ответ ещё разыгрывается (таймлайн торможения), завершаем его без анимаций.
    finishPendingAnswer(index, { silent: true })
    if (round.status !== 'closed') state.closeRound(index)
    setRoundState(index, 'closed')
    if (c.nextBtn) c.nextBtn.hidden = false
    if (c.replayBtn) c.replayBtn.disabled = false
    if (c.replayLabel) c.replayLabel.textContent = 'Прослушать оригинал'
    setStatus(index, isRoundCorrect(index, round) ? 'ВЕРНО · +1' : 'МИМО')
    return
  }

  if (autoPlayed[index]) {
    if (round.status !== 'idle') state.setStatus(index, 'idle')
    setRoundState(index, 'idle')
    setStatus(
      index,
      audioEngine.isUnlocked() ? 'НАЖМИТЕ «ПОВТОРИТЬ ОТРЫВОК»' : 'НАЖМИТЕ, ЧТОБЫ ВКЛЮЧИТЬ ЗВУК',
    )
    return
  }

  startReverse(index)
}

function revealRound(index) {
  const c = controllers[index]
  const track = tracks[index]
  const round = state.get().rounds[index]
  if (!c || !track || !round || round.chosen == null || round.revealed) return

  const seq = answerSeqs[index]
  if (seq) {
    if (seq.revealed) return
    seq.revealed = true
  }

  const correct = isRoundCorrect(index, round)
  state.markRevealed(index)
  setRoundState(index, 'revealed')
  c.section.dataset.outcome = correct ? 'correct' : 'wrong'
  c.turntable.setLabel(track)
  setStatus(index, correct ? 'ВЕРНО · +1' : 'МИМО')
  // Если вердикт вынесли без подсказки — открываем варианты перед раскрытием ответа.
  c.answers.show({ animate: false })
  markHintOpen(index)
  c.answers.reveal({
    correct,
    correctIndex: track.correctIndex,
    track,
    score: state.get().score,
    total,
    roundNumber: index + 1,
    onExpand: () => {
      if (!destroyed) ScrollTrigger.refresh()
    },
  })
  if (c.replayBtn) c.replayBtn.disabled = false
  if (c.replayLabel) c.replayLabel.textContent = 'Прослушать оригинал'
}

function showNext(index) {
  const c = controllers[index]
  if (!c?.nextBtn) return
  const wasHidden = c.nextBtn.hidden
  c.nextBtn.hidden = false
  if (!wasHidden || prefersReducedMotion()) return
  gsap.fromTo(
    c.nextBtn,
    { y: 12, autoAlpha: 0 },
    { y: 0, autoAlpha: 1, duration: 0.3, ease: 'power2.out', clearProps: 'transform,opacity,visibility' },
  )
}

function finishPendingAnswer(index, { silent = false } = {}) {
  if (answerTimelines[index]) {
    answerTimelines[index].kill()
    answerTimelines[index] = null
  }
  const seq = answerSeqs[index]
  if (seq) seq.cancelled = true
  answerSeqs[index] = null

  const c = controllers[index]
  const round = state.get().rounds[index]
  if (!c || !round || round.chosen == null) return

  if (!round.revealed) {
    revealRound(index)
    if (silent) {
      if (c.nextBtn) c.nextBtn.hidden = false
    } else {
      showNext(index)
    }
  } else if (c.nextBtn) {
    c.nextBtn.hidden = false
  }
}

async function beginForward(index, result, unlockPromise, seq) {
  if (seq.cancelled || destroyed) return
  const c = controllers[index]
  const track = tracks[index]
  const round = state.get().rounds[index]
  if (!c || !track || !round) return
  // Раунд уже закрыт (ушли из секции) — не запускаем оригинал вне раунда.
  if (round.status === 'closed' || state.get().activeRound !== index) return

  state.setStatus(index, 'forward')
  setRoundState(index, 'forward')
  if (!seq.revealed) setStatus(index, 'ОРИГИНАЛ ЗВУЧИТ')

  let unlocked = false
  try {
    unlocked = Boolean(await unlockPromise)
  } catch {
    unlocked = false
  }
  if (seq.cancelled || destroyed) return
  if (!unlocked || !audioEngine.isUnlocked()) {
    if (!seq.revealed) setStatus(index, 'ВКЛЮЧИТЕ ЗВУК КНОПКОЙ В ШАПКЕ')
    return
  }

  activePlayback = { index, mode: 'forward' }
  c.vu.start()
  if (!seq.revealed) setStatus(index, 'ОРИГИНАЛ ЗВУЧИТ')
  void result
  Promise.resolve(audioEngine.playForward(track, { fadeIn: 0.02, fadeOut: 1.5 })).catch(() => {})
}

function handleVerdict(index, correct) {
  if (destroyed) return
  const c = controllers[index]
  const track = tracks[index]
  const round = state.get().rounds[index]
  if (!c || !track || !round || round.chosen != null) return

  // unlock() вызывается синхронно внутри жеста пользователя.
  const wasUnlocked = audioEngine.isUnlocked()
  let unlockPromise
  try {
    unlockPromise = Promise.resolve(audioEngine.unlock())
  } catch {
    unlockPromise = Promise.resolve(false)
  }

  if (state.get().activeRound !== index) state.setActive(index)
  const result = state.judge(index, Boolean(correct))
  if (result.duplicate) return

  // Подсказка открывается и при вердикте без неё — чтобы было что раскрыть.
  showHint(index, { silent: true })
  setVerdictUI(index, Boolean(correct))

  // Останавливаем реверс/предыдущий раунд (60 мс), винил дальше тормозит тонарм.
  if (activePlayback && activePlayback.index !== index) {
    const prev = controllers[activePlayback.index]
    prev?.vu.stop()
    prev?.turntable.armUp()
    prev?.turntable.pause()
  }
  activePlayback = null
  audioEngine.stop({ fade: 0.06 })

  const seq = { cancelled: false, revealed: false }
  answerSeqs[index] = seq
  setRoundState(index, 'braking')
  setStatus(index, 'МОТОР ТОРМОЗИТ…')
  if (c.replayBtn) c.replayBtn.disabled = true
  c.turntable.brakeToForward()
  c.vu.start()

  if (wasUnlocked) {
    try {
      audioEngine.playScratch()
    } catch {
      // скретч не обязателен
    }
  } else {
    unlockPromise
      .then((ok) => {
        if (ok && !seq.cancelled && !seq.revealed && !destroyed) {
          try {
            audioEngine.playScratch()
          } catch {
            // скретч не обязателен
          }
        }
      })
      .catch(() => {})
  }

  const tl = gsap.timeline({
    onComplete: () => {
      if (answerTimelines[index] === tl) answerTimelines[index] = null
    },
  })
  answerTimelines[index] = tl
  tl.call(() => beginForward(index, result, unlockPromise, seq), null, 0.85)
  tl.call(() => revealRound(index), null, 1.3)
  tl.call(() => showNext(index), null, 1.9)
}

async function handleReplay(index) {
  if (destroyed) return
  const c = controllers[index]
  const track = tracks[index]
  const round = state.get().rounds[index]
  if (!c || !track || !round) return

  // До ответа — перезапуск реверса.
  if (round.chosen == null) {
    if (!audioEngine.isUnlocked()) {
      let ok = false
      try {
        ok = Boolean(await audioEngine.unlock())
      } catch {
        ok = false
      }
      if (destroyed) return
      if (!ok) {
        setStatus(index, 'НАЖМИТЕ, ЧТОБЫ ВКЛЮЧИТЬ ЗВУК')
        return
      }
    }
    startReverse(index)
    return
  }

  // После ответа — воспроизведение оригинала.
  if (!audioEngine.isUnlocked()) {
    let ok = false
    try {
      ok = Boolean(await audioEngine.unlock())
    } catch {
      ok = false
    }
    if (destroyed) return
    if (!ok) {
      setStatus(index, 'ВКЛЮЧИТЕ ЗВУК КНОПКОЙ В ШАПКЕ')
      return
    }
  }
  if (destroyed) return

  if (answerTimelines[index]) {
    answerTimelines[index].kill()
    answerTimelines[index] = null
  }
  if (answerSeqs[index]) {
    answerSeqs[index].cancelled = true
    answerSeqs[index] = null
  }
  if (!round.revealed) {
    revealRound(index)
    if (c.nextBtn) c.nextBtn.hidden = false
  }

  if (activePlayback && activePlayback.index !== index) {
    const prev = controllers[activePlayback.index]
    prev?.vu.stop()
    prev?.turntable.armUp()
    prev?.turntable.pause()
  }
  activePlayback = null
  audioEngine.stop({ fade: 0.06 })

  if (state.get().activeRound !== index) state.setActive(index)
  state.setStatus(index, 'revealed')
  activePlayback = { index, mode: 'forward' }
  setRoundState(index, round.revealed ? 'revealed' : 'forward')
  setStatus(index, 'ОРИГИНАЛ ЗВУЧИТ')
  c.turntable.armDown()
  c.turntable.spin('cw')
  c.vu.start()
  Promise.resolve(audioEngine.playForward(track, { fadeIn: 0.02, fadeOut: 1.5 })).catch(() => {})
}

function handleNext(index) {
  if (destroyed) return
  if (index + 1 < total) {
    scrollToId(`#round-${index + 2}`, { duration: 1.2 })
  } else {
    state.finish()
    updateCertificate()
    scrollToId('#results', { duration: 1.2 })
  }
}

function leaveRound(index) {
  if (destroyed || resettingScroll) return
  const c = controllers[index]
  const round = state.get().rounds[index]
  if (!c || !round) return

  const wasActive = Boolean(activePlayback && activePlayback.index === index)
  const wasAnswered = round.chosen != null

  if (wasAnswered) finishPendingAnswer(index, { silent: true })

  if (wasActive) {
    activePlayback = null
    audioEngine.stop({ fade: 0.15 })
  }
  c.vu.stop()
  c.turntable.armUp()
  c.turntable.pause()

  if (wasAnswered) {
    if (round.status !== 'closed' || state.get().activeRound === index) state.closeRound(index)
    setRoundState(index, 'closed')
    if (c.nextBtn) c.nextBtn.hidden = false
    if (round.revealed) setStatus(index, isRoundCorrect(index, round) ? 'ВЕРНО · +1' : 'МИМО')
  } else {
    if (activePlayback && activePlayback.index === index) activePlayback = null
    if (state.get().activeRound === index) state.setActive(null)
    if (round.status !== 'idle') state.setStatus(index, 'idle')
    setRoundState(index, 'idle')
    setStatus(
      index,
      autoPlayed[index] ? 'НАЖМИТЕ «ПОВТОРИТЬ ОТРЫВОК»' : 'НАЖМИТЕ, ЧТОБЫ ВКЛЮЧИТЬ ЗВУК',
    )
  }
}

function resetQuiz() {
  if (destroyed) return

  resettingScroll = true
  if (resetScrollTimer) {
    clearTimeout(resetScrollTimer)
    resetScrollTimer = null
  }

  audioEngine.stop({ fade: 0.05 })
  activePlayback = null

  for (let i = 0; i < total; i += 1) {
    if (answerTimelines[i]) {
      answerTimelines[i].kill()
      answerTimelines[i] = null
    }
    if (answerSeqs[i]) answerSeqs[i].cancelled = true
    answerSeqs[i] = null
    autoPlayed[i] = false

    const c = controllers[i]
    if (!c) continue
    if (c.nextBtn) {
      gsap.killTweensOf(c.nextBtn)
      gsap.set(c.nextBtn, { clearProps: 'transform,opacity,visibility' })
      c.nextBtn.hidden = true
    }
    c.section.dataset.state = 'idle'
    delete c.section.dataset.outcome
    if (c.statusEl) c.statusEl.textContent = 'СЛУШАЕМ РЕВЕРС…'
    if (c.replayBtn) c.replayBtn.disabled = false
    if (c.replayLabel) c.replayLabel.textContent = 'Повторить отрывок'
    if (c.demoBadge) c.demoBadge.hidden = true
    if (c.hintBtn) {
      c.hintBtn.disabled = false
      c.hintBtn.setAttribute('aria-expanded', 'false')
      delete c.hintBtn.dataset.open
    }
    if (c.hintLabel) c.hintLabel.textContent = 'Показать подсказку'
    if (c.verdictGroup) delete c.verdictGroup.dataset.verdict
    for (const btn of c.verdictBtns) {
      btn.disabled = false
      delete btn.dataset.chosen
    }
    c.turntable.reset()
    c.vu.reset()
    c.answers.reset()
  }

  state.reset()
  progress.reset()
  resetRoundScoreText()

  heroTurntable.reset()
  heroVu.reset()
  heroVu.start()
  hero.reset?.()
  certificate.reset()
  updateCertificate()
  ScrollTrigger.refresh()

  if (liveTimer) {
    clearTimeout(liveTimer)
    liveTimer = null
  }
  if (liveRegion) liveRegion.textContent = ''

  const finishResetScroll = () => {
    if (resetScrollTimer) {
      clearTimeout(resetScrollTimer)
      resetScrollTimer = null
    }
    resettingScroll = false
  }

  // Сброс свернул раскрытые карточки — высота страницы уменьшилась, и браузер
  // мог сдвинуть нативный скролл. Целимся в абсолютный 0, а не в элемент через
  // getBoundingClientRect + animatedScroll, чтобы не промахнуться мимо верха.
  if (prefersReducedMotion()) {
    lenis.scrollTo(0, { immediate: true, force: true })
    finishResetScroll()
  } else {
    lenis.scrollTo(0, {
      duration: 1.2,
      easing: (t) => 1 - Math.pow(1 - t, 3),
      force: true,
      onComplete: finishResetScroll,
    })
    // Страховка на случай прерванного пользователем скролла.
    resetScrollTimer = setTimeout(finishResetScroll, 1600)
  }
}

// --- подписки state → UI ----------------------------------------------------
const offQuizState = state.subscribe((event) => {
  if (destroyed) return
  switch (event.type) {
    case 'round:active':
      if (event.index != null) progress.setActive(event.index)
      break
    case 'score:change':
      progress.setScore(event.score, { animate: (event.delta ?? 0) !== 0 })
      updateRoundScores()
      break
    case 'round:revealed':
      progress.markAnswered(event.index, event.correct)
      updateCertificate()
      break
    case 'quiz:finished':
      updateCertificate()
      break
    default:
      break
  }
})

// --- события AudioEngine ----------------------------------------------------
const offAudioState = audioEngine.on('state', (snapshot) => applySoundState(snapshot))

const offFallback = audioEngine.on('fallback', ({ id, track } = {}) => {
  if (destroyed) return
  const index = tracks.findIndex((item) => item.id === id || item === track)
  if (index < 0) return
  const badge = controllers[index]?.demoBadge
  if (badge) badge.hidden = false
})

const offEnded = audioEngine.on('ended', ({ mode, trackId } = {}) => {
  if (destroyed) return
  const index = tracks.findIndex((item) => item.id === trackId)
  if (index < 0) return
  const c = controllers[index]
  const round = state.get().rounds[index]
  if (!c || !round) return

  const isActive = Boolean(activePlayback && activePlayback.index === index)
  if (!isActive) return
  activePlayback = null

  c.vu.stop()
  c.turntable.armUp()
  c.turntable.pause()

  if (mode === 'reverse') {
    if (round.chosen != null || round.revealed) return
    if (state.get().activeRound === index) state.setActive(null)
    state.setStatus(index, 'idle')
    setRoundState(index, 'idle')
    setStatus(index, 'ОТРЫВОК ЗАКОНЧЕН · ПОВТОРИТЕ')
  } else if (mode === 'forward') {
    if (round.chosen != null) {
      if (round.status !== 'closed' || state.get().activeRound === index) state.closeRound(index)
      setRoundState(index, 'closed')
      if (round.revealed) setStatus(index, isRoundCorrect(index, round) ? 'ВЕРНО · +1' : 'МИМО')
    }
  }
})

// --- активация раундов и финиш по скроллу ------------------------------------
let appContext = null
let activationTriggers = []
let resultsTrigger = null

appContext = gsap.context(() => {
  activationTriggers = controllers.map((c, index) => {
    if (!c) return null
    return ScrollTrigger.create({
      trigger: c.section,
      start: 'top 55%',
      end: 'bottom 45%',
      onEnter: () => enterRound(index),
      onEnterBack: () => enterRound(index),
      onLeave: () => leaveRound(index),
      onLeaveBack: () => leaveRound(index),
    })
  })

  resultsTrigger = ScrollTrigger.create({
    trigger: '#results',
    start: 'top 65%',
    onEnter: () => {
      if (!state.get().finished) state.finish()
      updateCertificate()
    },
    onEnterBack: () => {
      updateCertificate()
    },
  })
}, root)

// --- якорные переходы через Lenis ------------------------------------------
function handleAnchorClick(event) {
  const target = event.target instanceof Element ? event.target : null
  const link = target?.closest('a[href^="#"]')
  if (!link) return
  const href = link.getAttribute('href')
  if (!href || href === '#') {
    event.preventDefault()
    return
  }
  const anchor = document.querySelector(href)
  if (!anchor) return
  event.preventDefault()
  if (link.classList.contains('skip-link')) {
    anchor.setAttribute('tabindex', '-1')
    anchor.focus({ preventScroll: true })
    scrollToId(href, { duration: 0.6 })
    return
  }
  scrollToId(href, { duration: 1.2 })
}
document.addEventListener('click', handleAnchorClick)

// --- скролл-анимации: gsap.context + gsap.matchMedia ------------------------
let mm = gsap.matchMedia()
let heroParallax = null
let heroIntroPlayed = false

function waitForFonts() {
  return new Promise((resolve) => {
    let settled = false
    let timer = null
    const finish = () => {
      if (settled) return
      settled = true
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      resolve()
    }
    if (document.fonts?.ready && typeof document.fonts.ready.then === 'function') {
      document.fonts.ready.then(finish).catch(finish)
    } else {
      finish()
    }
    timer = setTimeout(finish, 1500)
  })
}

mm.add('(prefers-reduced-motion: no-preference)', () => {
  root.dataset.motion = 'ok'
  let active = true
  const localContexts = []
  heroIntroPlayed = false

  // Стартовое состояние hero до появления шрифтов.
  const initialCtx = gsap.context(() => {
    if (!heroEl) return
    const copy = heroEl.querySelectorAll(
      '.hero__kicker, .hero__title, .hero__lead, .rules__item, .hero__cta-row, .hero__meta',
    )
    if (copy.length) gsap.set(copy, { y: 24, autoAlpha: 0 })
    const visual = heroEl.querySelector('.hero__visual')
    if (visual) gsap.set(visual, { autoAlpha: 0, y: 16, rotation: 2 })
    const decor = heroEl.querySelectorAll('.hero__stamp, .hero__caption, .hero__serial')
    if (decor.length) gsap.set(decor, { autoAlpha: 0 })
  }, heroEl)
  if (initialCtx) localContexts.push(initialCtx)

  if (heroEl) {
    waitForFonts()
      .then(() => {
        if (destroyed || !active) return
        ScrollTrigger.refresh()
        if (heroIntroPlayed) return
        heroIntroPlayed = true
        const playCtx = gsap.context(() => {
          const tl = gsap.timeline({ defaults: { ease: 'power2.out' } })
          const copy = heroEl.querySelectorAll(
            '.hero__kicker, .hero__title, .hero__lead, .rules__item, .hero__cta-row, .hero__meta',
          )
          if (copy.length) {
            tl.to(copy, { y: 0, autoAlpha: 1, duration: 0.6, stagger: 0.08 }, 0)
          }
          const visual = heroEl.querySelector('.hero__visual')
          if (visual) {
            tl.to(visual, { autoAlpha: 1, y: 0, rotation: 0, duration: 0.8 }, 0.1)
          }
          const decor = heroEl.querySelectorAll('.hero__stamp, .hero__caption, .hero__serial')
          if (decor.length) {
            tl.to(decor, { autoAlpha: 1, duration: 0.5, stagger: 0.06 }, 0.35)
          }
        }, heroEl)
        if (playCtx) localContexts.push(playCtx)
      })
      .catch(() => {})
  }

  // Параллакс винила в hero (≤ 40px, только transform).
  const heroVinyl = heroEl?.querySelector('[data-vinyl]')
  if (heroEl && heroVinyl) {
    heroParallax = gsap.to(heroVinyl, {
      y: 40,
      ease: 'none',
      scrollTrigger: {
        trigger: heroEl,
        start: 'top top',
        end: 'bottom top',
        scrub: true,
      },
    })
  }

  // Появления секций раундов.
  for (const c of controllers) {
    if (!c) continue
    const ctx = gsap.context(() => {
      const header = c.section.querySelector('.round__header')
      const stage = c.section.querySelector('.round__stage')
      const panel = c.section.querySelector('.round__panel')
      const tl = gsap.timeline({ paused: true, defaults: { ease: 'power2.out' } })

      if (header) {
        gsap.set(header, { y: 18, autoAlpha: 0 })
        tl.to(header, { y: 0, autoAlpha: 1, duration: 0.5 }, 0)
      }
      if (stage) {
        gsap.set(stage, { x: -24, autoAlpha: 0 })
        tl.to(stage, { x: 0, autoAlpha: 1, duration: 0.6 }, 0)
      }
      if (panel) {
        gsap.set(panel, { x: 24, autoAlpha: 0 })
        tl.to(panel, { x: 0, autoAlpha: 1, duration: 0.6 }, 0)
      }

      const play = () => tl.play()
      const st = ScrollTrigger.create({
        trigger: c.section,
        start: 'top 72%',
        once: true,
        onEnter: play,
      })
      // Если секция уже в зоне видимости при инициализации.
      if (st.isActive || c.section.getBoundingClientRect().top < window.innerHeight * 0.72) {
        play()
      }
    }, c.section)
    if (ctx) localContexts.push(ctx)
  }

  return () => {
    active = false
    for (const ctx of localContexts) ctx.revert()
    localContexts.length = 0
    if (heroParallax) {
      heroParallax.kill()
      heroParallax = null
    }
  }
})

mm.add('(prefers-reduced-motion: reduce)', () => {
  root.dataset.motion = 'reduce'
})

// --- начальная синхронизация -------------------------------------------------
updateRoundScores()
updateCertificate()
ScrollTrigger.refresh()

// --- очистка / HMR ----------------------------------------------------------
function cleanup() {
  if (destroyed) return
  destroyed = true

  if (liveTimer) {
    clearTimeout(liveTimer)
    liveTimer = null
  }
  if (resetScrollTimer) {
    clearTimeout(resetScrollTimer)
    resetScrollTimer = null
  }
  resettingScroll = false

  removeFirstGestureListeners()
  document.removeEventListener('click', handleAnchorClick)
  soundToggle?.removeEventListener('click', handleSoundToggle)

  offQuizState?.()
  offAudioState?.()
  offFallback?.()
  offEnded?.()

  if (mm) {
    mm.revert()
    mm = null
  }
  for (const tl of answerTimelines) if (tl) tl.kill()
  answerTimelines.fill(null)
  answerSeqs.fill(null)

  for (const trigger of activationTriggers) if (trigger) trigger.kill()
  activationTriggers = []
  if (resultsTrigger) {
    resultsTrigger.kill()
    resultsTrigger = null
  }
  if (appContext) {
    appContext.revert()
    appContext = null
  }

  hero.destroy()
  heroTurntable.destroy()
  heroVu.destroy()
  for (const c of controllers) c?.cleanup()

  progress?.destroy()
  certificate?.destroy()
  if (uiContext) {
    uiContext.revert()
    uiContext = null
  }

  audioEngine.stop({ fade: 0.01 })
}

import.meta.hot?.dispose(() => {
  cleanup()
  audioEngine.dispose()
})
