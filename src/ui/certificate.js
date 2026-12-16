import { gsap, ScrollTrigger, scrollToId } from '../scroll/scroll.js'
import {
  certificateTexts,
  formatBreakdown,
  formatCertificateDate,
  getTier,
  tiers,
} from '../data/results.js'
import { el, prefersReducedMotion } from './dom.js'

function sealMarkup() {
  return `
  <svg class="certificate__seal-svg" viewBox="0 0 140 140" aria-hidden="true" focusable="false">
    <defs>
      <path id="seal-circle-path" d="M70,70 m-49,0 a49,49 0 1,1 98,0 a49,49 0 1,1 -98,0" />
    </defs>
    <circle class="certificate__seal-ring" cx="70" cy="70" r="66" />
    <circle class="certificate__seal-ring certificate__seal-ring--inner" cx="70" cy="70" r="61" />
    <g class="certificate__seal-text">
      <text>
        <textPath href="#seal-circle-path" startOffset="0">ОБРАТНАЯ СТОРОНА · СТУДИЯ 33⅓ · СЕАНС 001 ·</textPath>
      </text>
    </g>
    <circle class="certificate__seal-vinyl" cx="70" cy="70" r="31" />
    <circle class="certificate__seal-groove" cx="70" cy="70" r="24" />
    <circle class="certificate__seal-groove" cx="70" cy="70" r="18" />
    <circle class="certificate__seal-label" cx="70" cy="70" r="9" />
    <circle class="certificate__seal-spindle" cx="70" cy="70" r="2" />
    <path class="certificate__seal-arm" d="M88 36 L73 69" />
    <circle class="certificate__seal-pivot" cx="89" cy="34" r="4.5" />
  </svg>`
}

const SCRIBBLE_SVG = `
<svg class="certificate__signature-svg" viewBox="0 0 160 44" aria-hidden="true" focusable="false">
  <path d="M6 30 C 18 4, 26 38, 36 20 C 44 6, 48 36, 58 24 C 66 14, 72 32, 84 18 C 94 8, 98 30, 110 22 C 122 14, 132 26, 152 14" />
</svg>`

/** Сертификат: счёт, тир, разбор, печать, переворот и reset. */
export function initCertificate(host, { tiers: tiersOption, tracks = [], onReset } = {}) {
  const empty = { render() {}, reset() {}, destroy() {} }
  if (!host) return empty
  void tiersOption

  const total = tracks.length
  const sealToneBoundary = tiers[2]?.min ?? 0
  const sessionDate = new Date()

  const card = el('div', { class: 'cert-card', 'data-cert-card': true })
  const front = el('div', { class: 'cert-card__face cert-card__face--front' })
  const back = el('div', { class: 'cert-card__face cert-card__face--back' })

  const certificate = el('article', { class: 'certificate' })
  certificate.append(
    el('span', { class: 'screw screw--tl', 'aria-hidden': 'true' }),
    el('span', { class: 'screw screw--tr', 'aria-hidden': 'true' }),
    el('span', { class: 'screw screw--bl', 'aria-hidden': 'true' }),
    el('span', { class: 'screw screw--br', 'aria-hidden': 'true' }),
  )

  const kicker = el('p', {
    class: 'certificate__kicker',
    text: `СТУДИЯ «ОБРАТНАЯ СТОРОНА» · ${certificateTexts.kicker}`,
  })
  const title = el('h2', {
    id: 'results-title',
    class: 'certificate__title',
    text: certificateTexts.title,
  })
  const intro = el('p', { class: 'certificate__intro', text: certificateTexts.introWithScore })

  const scoreValue = el('span', { class: 'certificate__score-value', 'data-cert-score': true, text: '0' })
  const scoreBlock = el('p', {
    class: 'certificate__score',
    'aria-label': `Счёт: 0 ${certificateTexts.scoreUnit}`,
  })
  scoreBlock.append(scoreValue, el('span', { class: 'certificate__score-unit', text: `/ ${total}` }))

  const tierName = el('p', { class: 'certificate__tier', 'data-cert-tier': true, text: '' })
  const tierLine = el('p', { class: 'certificate__tier-line', 'data-cert-tier-line': true, text: '' })

  const breakdown = el('ol', { class: 'certificate__breakdown', 'data-cert-breakdown': true })

  const signature = el('div', { class: 'certificate__signature' }, [
    el('span', { class: 'certificate__signature-scribble', html: SCRIBBLE_SVG }),
    el('span', { class: 'certificate__signature-line', 'aria-hidden': 'true' }),
    el('span', { class: 'certificate__signature-label', text: certificateTexts.signature }),
  ])

  const seal = el('div', { class: 'certificate__seal', 'data-seal-tone': 'verdigris' })
  seal.innerHTML = sealMarkup()

  const sessionDateEl = el('span', {
    class: 'certificate__meta-value',
    'data-cert-date': true,
    text: formatCertificateDate(sessionDate),
  })
  const meta = el('div', { class: 'certificate__meta' }, [
    el('span', { class: 'certificate__meta-block' }, [
      el('span', { class: 'certificate__meta-label', text: 'ДАТА СЕАНСА' }),
      sessionDateEl,
    ]),
    el('span', { class: 'certificate__meta-block' }, [
      el('span', { class: 'certificate__meta-label', text: 'СЕРИЙНЫЙ НОМЕР' }),
      el('span', { class: 'certificate__meta-value', text: certificateTexts.serial }),
    ]),
  ])

  const footer = el('div', { class: 'certificate__footer' }, [signature, seal, meta])
  const disclaimer = el('p', { class: 'certificate__disclaimer', text: certificateTexts.disclaimer })

  const inner = el('div', { class: 'certificate__inner' }, [
    el('header', { class: 'certificate__head' }, [kicker, title]),
    intro,
    scoreBlock,
    tierName,
    tierLine,
    breakdown,
    footer,
    disclaimer,
  ])
  certificate.append(inner)
  front.append(certificate)

  // Оборотная сторона — появляется при перевороте перед reset.
  const backKicker = el('p', { class: 'cert-card__back-kicker', text: certificateTexts.flipBackKicker })
  const backTitle = el('p', { class: 'cert-card__back-title' }, [
    'Сторона ',
    el('em', { text: 'B' }),
  ])
  const backText = el('p', {
    class: 'cert-card__back-text',
    text: 'Плёнка не пострадала. Игла поднята, мотор остыл, можно запустить сеанс заново.',
  })
  const backCta = el('button', { class: 'btn btn--primary', type: 'button', 'data-cert-reset-back': true }, [
    el('span', { text: certificateTexts.resetCta }),
  ])
  front.setAttribute('data-face', 'front')
  back.append(backKicker, backTitle, backText, backCta)
  back.setAttribute('data-face', 'back')

  card.append(front, back)

  const returnBtn = el('button', {
    class: 'btn btn--secondary cert__return',
    type: 'button',
    'data-cert-return': true,
    hidden: true,
  }, [el('span', { text: certificateTexts.returnCta })])

  const resetBtn = el('button', {
    class: 'btn btn--primary cert__reset',
    type: 'button',
    'data-cert-reset': true,
  }, [el('span', { text: certificateTexts.resetCta })])

  const scene = el('div', { class: 'cert__scene' }, [card])
  host.replaceChildren(returnBtn, scene, resetBtn)

  const countState = { value: 0 }
  let renderedScore = 0
  let renderedTier = getTier(0)
  let firstMissedIndex = null
  let entrancePlayed = false
  let flipping = false
  let destroyed = false
  let entranceTrigger = null
  let resetTimeline = null
  let sealTween = null
  let countTween = null

  function renderBreakdown(rounds) {
    const items = formatBreakdown(tracks, rounds)
    breakdown.replaceChildren()
    let firstMissed = null
    for (const item of items) {
      if (item.status === 'missed' && firstMissed == null) firstMissed = item.index
      const row = el('li', { class: 'certificate__row', 'data-status': item.status })
      const body = el('span', { class: 'certificate__row-body' })
      body.append(
        el('span', { class: 'certificate__row-label', text: item.correctLabel }),
        el('span', { class: 'certificate__row-mark', 'aria-hidden': 'true', text: item.mark }),
      )
      if (item.status === 'wrong' && item.chosenLabel) {
        body.append(
          el('span', { class: 'certificate__row-chosen', text: `вы: ${item.chosenLabel}` }),
        )
      }
      row.append(
        el('span', { class: 'certificate__row-num', text: item.number }),
        body,
      )
      breakdown.append(row)
    }
    firstMissedIndex = firstMissed
    return items
  }

  let anyChosen = false

  function render(data = {}) {
    if (destroyed) return
    const rounds = Array.isArray(data.rounds) ? data.rounds : []
    anyChosen = rounds.some((round) => round && round.chosen != null)
    renderedScore = Math.max(0, Math.min(total, Number(data.score) || 0))
    renderedTier = getTier(renderedScore)
    renderBreakdown(rounds)

    tierName.textContent = `«${renderedTier.name}»`
    tierLine.textContent = renderedTier.line
    scoreBlock.setAttribute('aria-label', `Счёт: ${renderedScore} ${certificateTexts.scoreUnit}`)
    seal.dataset.sealTone = renderedScore >= sealToneBoundary ? 'verdigris' : 'terracotta'
    if (data.date) sessionDateEl.textContent = formatCertificateDate(data.date)

    if (entrancePlayed) {
      if (countTween) countTween.kill()
      countState.value = renderedScore
      scoreValue.textContent = String(renderedScore)
    } else {
      scoreValue.textContent = String(renderedScore)
    }

    if (returnBtn) {
      if (firstMissedIndex != null && anyChosen) returnBtn.removeAttribute('hidden')
      else returnBtn.setAttribute('hidden', '')
    }
  }

  function playEntrance() {
    if (destroyed || entrancePlayed) return
    entrancePlayed = true
    if (prefersReducedMotion()) {
      gsap.set(seal, { autoAlpha: 1, scale: 1, rotation: -6 })
      scoreValue.textContent = String(renderedScore)
      return
    }

    if (sealTween) sealTween.kill()
    if (countTween) countTween.kill()

    const tl = gsap.timeline()
    tl.fromTo(
      card,
      { y: 24, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.6, ease: 'power2.out', clearProps: 'transform,opacity' },
      0,
    )
    tl.add(
      gsap.fromTo(
        seal,
        { autoAlpha: 0, scale: 0.92, rotation: -8 },
        { autoAlpha: 1, scale: 1, rotation: -6, duration: 0.7, ease: 'power2.out' },
      ),
      0.15,
    )
    countState.value = 0
    scoreValue.textContent = '0'
    countTween = gsap.to(countState, {
      value: renderedScore,
      duration: 1.2,
      ease: 'power1.out',
      delay: 0.1,
      onUpdate: () => {
        scoreValue.textContent = String(Math.round(countState.value))
      },
      onComplete: () => {
        countState.value = renderedScore
        scoreValue.textContent = String(renderedScore)
      },
    })
    sealTween = tl
  }

  function reset() {
    if (destroyed) return
    if (resetTimeline) {
      resetTimeline.kill()
      resetTimeline = null
    }
    if (sealTween) {
      sealTween.kill()
      sealTween = null
    }
    if (countTween) {
      countTween.kill()
      countTween = null
    }
    gsap.killTweensOf(card)
    gsap.killTweensOf(seal)
    gsap.set(card, { rotationY: 0, clearProps: 'transform' })
    gsap.set(card, { rotationY: 0 })
    flipping = false
    entrancePlayed = false
    countState.value = 0
    if (prefersReducedMotion()) {
      gsap.set(seal, { autoAlpha: 1, scale: 1, rotation: -6 })
    } else {
      gsap.set(seal, { autoAlpha: 0, scale: 0.92, rotation: -8 })
    }
  }

  function triggerReset() {
    if (destroyed || flipping) return
    if (prefersReducedMotion()) {
      flipping = false
      if (typeof onReset === 'function') onReset()
      else {
        reset()
        scrollToId('#hero')
      }
      return
    }
    flipping = true
    if (resetTimeline) resetTimeline.kill()
    const tl = gsap.timeline()
    resetTimeline = tl
    tl.to(card, { rotationY: 180, duration: 0.6, ease: 'power2.inOut' })
    tl.to({}, { duration: 0.4 })
    tl.call(() => {
      resetTimeline = null
      flipping = false
      if (typeof onReset === 'function') onReset()
      else {
        reset()
        scrollToId('#hero')
      }
    })
  }

  const offReset = () => triggerReset()
  resetBtn.addEventListener('click', offReset)
  backCta.addEventListener('click', offReset)

  const handleReturn = () => {
    if (destroyed || firstMissedIndex == null) return
    scrollToId(`#round-${firstMissedIndex + 1}`, { duration: 1.2 })
  }
  returnBtn.addEventListener('click', handleReturn)

  entranceTrigger = ScrollTrigger.create({
    trigger: host,
    start: 'top 60%',
    onEnter: () => playEntrance(),
  })

  // Начальное состояние.
  render({ rounds: tracks.map(() => ({ chosen: null })), score: 0 })
  if (prefersReducedMotion()) {
    gsap.set(seal, { autoAlpha: 1, scale: 1, rotation: -6 })
  } else {
    gsap.set(seal, { autoAlpha: 0, scale: 0.92, rotation: -8 })
  }

  function destroy() {
    if (destroyed) return
    destroyed = true
    if (entranceTrigger) {
      entranceTrigger.kill()
      entranceTrigger = null
    }
    if (resetTimeline) resetTimeline.kill()
    if (sealTween) sealTween.kill()
    if (countTween) countTween.kill()
    gsap.killTweensOf(card)
    gsap.killTweensOf(seal)
    resetBtn.removeEventListener('click', offReset)
    backCta.removeEventListener('click', offReset)
    returnBtn.removeEventListener('click', handleReturn)
  }

  return { render, reset, destroy }
}
