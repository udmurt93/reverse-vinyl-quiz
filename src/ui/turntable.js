import { gsap } from '../scroll/scroll.js'
import { escapeHtml, prefersReducedMotion } from './dom.js'

const REST_ANGLE = -14
const PLAY_ANGLE = 6
const LIFT_ANGLE = 2
const OVERSHOOT_ANGLE = 7.6
const SPIN_SECONDS = 1.8
const ARM_DOWN_SECONDS = 0.9
const ARM_UP_SECONDS = 0.5
const BRAKE_SECONDS = 0.7

/**
 * Винил + поворотный SVG-тонарм + этикетка.
 * audio используется только для звука иглы (playNeedleDrop).
 */
export function initTurntable(el, { audio, roundIndex = 0 } = {}) {
  if (!el) {
    return {
      armDown() {},
      armUp() {},
      spin() {},
      pause() {},
      brakeToForward() {},
      setLabel() {},
      reset() {},
      destroy() {},
    }
  }

  const vinyl = el.querySelector('[data-vinyl]')
  const label = el.querySelector('[data-label]')
  const arm = el.querySelector('.tonearm__arm') || el.querySelector('[data-tonearm]')
  const initialLabelHtml = label ? label.innerHTML : ''
  const initialLabelClass = label ? label.className : ''

  const proxy = { angle: 0 }
  let spinTween = null
  let armTween = null
  let brakeTimeline = null
  let labelTween = null
  let direction = 0
  let destroyed = false

  function reduced() {
    return prefersReducedMotion()
  }

  function applyAngle() {
    if (vinyl) gsap.set(vinyl, { rotation: proxy.angle })
  }

  function normalize(angle) {
    const value = angle % 360
    proxy.angle = value
    return value
  }

  function killSpin() {
    if (spinTween) {
      spinTween.kill()
      spinTween = null
    }
    if (vinyl) {
      const current = Number(gsap.getProperty(vinyl, 'rotation')) || 0
      normalize(current)
    }
  }

  function killArm() {
    if (armTween) {
      armTween.kill()
      armTween = null
    }
  }

  function killBrake() {
    if (brakeTimeline) {
      brakeTimeline.kill()
      brakeTimeline = null
    }
  }

  if (arm) {
    gsap.set(arm, { transformOrigin: '44px 44px', rotation: REST_ANGLE })
  }
  if (vinyl) gsap.set(vinyl, { rotation: 0 })

  function spin(dir) {
    if (destroyed) return
    const sign = dir === 'cw' || dir === 1 ? 1 : -1
    direction = sign
    killBrake()
    killSpin()
    if (!vinyl || reduced()) return
    proxy.angle = normalize(Number(gsap.getProperty(vinyl, 'rotation')) || 0)
    const start = proxy.angle
    spinTween = gsap.to(proxy, {
      angle: start + 360 * sign,
      duration: SPIN_SECONDS,
      ease: 'none',
      repeat: -1,
      onUpdate: applyAngle,
      onRepeat: () => {
        // Держим угол в пределах оборота, чтобы не накапливать значение.
        const base = proxy.angle - 360 * sign
        void base
      },
    })
  }

  function pause() {
    killSpin()
    killBrake()
    direction = 0
  }

  function playNeedle() {
    if (destroyed) return
    if (audio && typeof audio.playNeedleDrop === 'function') {
      try {
        audio.playNeedleDrop()
      } catch {
        // звук недоступен — анимация важнее
      }
    }
  }

  function armDown({ needle = true } = {}) {
    if (destroyed || !arm) return
    killArm()
    if (reduced()) {
      gsap.set(arm, { rotation: PLAY_ANGLE })
      if (needle) playNeedle()
      return
    }
    const timeline = gsap.timeline()
    timeline.to(arm, {
      rotation: OVERSHOOT_ANGLE,
      duration: ARM_DOWN_SECONDS * 0.8,
      ease: 'power2.inOut',
    })
    timeline.to(arm, {
      rotation: PLAY_ANGLE,
      duration: ARM_DOWN_SECONDS * 0.2,
      ease: 'power2.inOut',
    })
    if (needle) timeline.call(playNeedle, null, ARM_DOWN_SECONDS * 0.85)
    armTween = timeline
  }

  function armUp() {
    if (destroyed || !arm) return
    killArm()
    if (reduced()) {
      gsap.set(arm, { rotation: REST_ANGLE })
      return
    }
    armTween = gsap.to(arm, {
      rotation: REST_ANGLE,
      duration: ARM_UP_SECONDS,
      ease: 'power2.out',
    })
  }

  /** Торможение 700ms с разворотом на CW и микро-жестом тонарма. */
  function brakeToForward() {
    if (destroyed) return
    killSpin()
    killBrake()
    const startAngle = normalize(Number(gsap.getProperty(vinyl, 'rotation')) || 0)
    const fromSign = direction || -1

    if (!vinyl || reduced()) {
      direction = 1
      if (!reduced()) {
        proxy.angle = startAngle
        spin('cw')
      }
      return
    }

    const tl = gsap.timeline()
    brakeTimeline = tl
    tl.to(proxy, {
      angle: startAngle + 150 * fromSign,
      duration: BRAKE_SECONDS,
      ease: 'power2.out',
      onUpdate: applyAngle,
    })

    // Микро-жест: тонарм слегка приподнимается и снова опускается (200ms).
    if (arm) {
      tl.to(
        arm,
        { rotation: LIFT_ANGLE + 1, duration: 0.1, ease: 'power2.out', overwrite: 'auto' },
        BRAKE_SECONDS,
      )
      tl.to(
        arm,
        { rotation: PLAY_ANGLE, duration: 0.1, ease: 'power2.in', overwrite: 'auto' },
        BRAKE_SECONDS + 0.1,
      )
    }

    tl.call(
      () => {
        brakeTimeline = null
        normalize(proxy.angle)
        spin('cw')
      },
      null,
      BRAKE_SECONDS,
    )
  }

  function setLabel(track) {
    if (destroyed || !label || !track) return
    label.classList.remove('vinyl__label--secret')
    label.classList.add('vinyl__label--original')

    if (track.cover) {
      // После ответа в центре винила показываем обложку вместо знака вопроса.
      label.classList.add('vinyl__label--cover')
      label.innerHTML = `<img class="vinyl__label-cover" src="${escapeHtml(track.cover)}" alt="" width="500" height="500" decoding="async">`
    } else {
      label.classList.remove('vinyl__label--cover')
      const year = track.year ?? ''
      label.innerHTML = `
        <span class="vinyl__label-top">СТОРОНА A · ${escapeHtml(year)}</span>
        <span class="vinyl__label-main">${escapeHtml(track.artist)} — ${escapeHtml(track.title)}</span>
        <span class="vinyl__label-bottom">ОРИГИНАЛ · 33⅓ RPM</span>`
    }

    if (!reduced()) {
      if (labelTween) labelTween.kill()
      labelTween = gsap.fromTo(
        label,
        { opacity: 0, scale: 0.94 },
        { opacity: 1, scale: 1, duration: 0.32, ease: 'power2.out', clearProps: 'transform' },
      )
    }
  }

  function reset() {
    if (destroyed) return
    killSpin()
    killArm()
    killBrake()
    if (labelTween) {
      labelTween.kill()
      labelTween = null
    }
    proxy.angle = 0
    direction = 0
    if (vinyl) gsap.set(vinyl, { rotation: 0 })
    if (arm) gsap.set(arm, { rotation: REST_ANGLE })
    if (label) {
      label.className = initialLabelClass
      label.innerHTML = initialLabelHtml
      gsap.set(label, { clearProps: 'opacity,transform' })
    }
  }

  function destroy() {
    if (destroyed) return
    destroyed = true
    killSpin()
    killArm()
    killBrake()
    if (labelTween) labelTween.kill()
    labelTween = null
  }

  // roundIndex оставлен в API для оркестрации/отладки.
  void roundIndex

  return {
    armDown,
    armUp,
    spin,
    pause,
    brakeToForward,
    setLabel,
    reset,
    destroy,
  }
}
