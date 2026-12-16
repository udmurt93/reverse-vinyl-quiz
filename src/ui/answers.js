import { gsap } from '../scroll/scroll.js'
import { el, prefersReducedMotion } from './dom.js'

const INDEX_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F']
const REVEAL_SECONDS = 0.5

function buildTypographicCover(track) {
  const cover = el('span', { class: 'answer-card__cover answer-card__cover--type', 'aria-hidden': 'true' })
  cover.append(
    el('span', { class: 'answer-card__cover-artist', text: track.artist }),
    el('span', { class: 'answer-card__cover-title', text: track.title }),
    el('span', { class: 'answer-card__cover-year', text: String(track.year ?? '') }),
  )
  return cover
}

function buildCover(track) {
  if (track && track.cover) {
    const img = el('img', {
      class: 'answer-card__cover-img',
      src: track.cover,
      alt: '',
      width: 96,
      height: 96,
      loading: 'lazy',
    })
    return el('span', { class: 'answer-card__cover', 'aria-hidden': 'true' }, [img])
  }
  return buildTypographicCover(track || { artist: '', title: '', year: '' })
}

function fillReveal(revealEl, track) {
  if (!revealEl || !track) return
  revealEl.replaceChildren()
  const inner = el('span', { class: 'answer-card__reveal-inner' })
  const body = el('span', { class: 'answer-card__reveal-body' })
  body.append(
    el('span', { class: 'answer-card__reveal-kicker', text: 'Правильный ответ' }),
    el('span', {
      class: 'answer-card__reveal-title',
      text: `${track.artist} — ${track.title}`,
    }),
  )
  if (track.year != null && track.year !== '') {
    body.append(el('span', { class: 'answer-card__reveal-year', text: String(track.year) }))
  }
  body.append(el('span', { class: 'answer-card__reveal-fact', text: track.fact || '' }))
  inner.append(buildCover(track), body)
  revealEl.append(inner)
}

/**
 * Подсказка-варианты ответа: по умолчанию скрыта и пуста,
 * карточки строятся и показываются только по кнопке «Подсказка».
 * Карточки неинтерактивны — вердикт «Верно / Мимо» выносит ведущий.
 */
export function initAnswers(host, { options = [] } = {}) {
  const empty = {
    show() {
      return false
    },
    reveal() {},
    reset() {},
    announce() {},
    isShown() {
      return false
    },
    destroy() {},
  }
  if (!host) return empty

  const cards = []
  const cleanups = []
  let built = false
  let shown = false
  let destroyed = false
  let liveTimer = null

  host.hidden = true

  // aria-live вне <ol>, чтобы не ломать семантику списка карточек.
  const liveParent = host.parentElement
  const live = liveParent
    ? el('p', {
        class: 'visually-hidden',
        'aria-live': 'polite',
        'aria-atomic': 'true',
        'data-answers-live': 'true',
      })
    : null
  if (live && liveParent) {
    liveParent.append(live)
    cleanups.push(() => live.remove())
  }

  function announce(text) {
    if (!live || destroyed) return
    if (liveTimer) clearTimeout(liveTimer)
    live.textContent = ''
    if (!text) return
    liveTimer = setTimeout(() => {
      liveTimer = null
      if (!destroyed) live.textContent = text
    }, 20)
  }

  function buildCards() {
    if (built) return
    built = true
    options.forEach((option, index) => {
      const card = el(
        'li',
        {
          class: 'answer-card',
          'data-index': index,
        },
        [
          el('span', {
            class: 'answer-card__index',
            'aria-hidden': 'true',
            text: INDEX_LETTERS[index] || String(index + 1),
          }),
          el('span', { class: 'answer-card__text' }, [
            el('strong', { class: 'answer-card__artist', text: option.artist }),
            el('span', { class: 'answer-card__dash', 'aria-hidden': 'true', text: ' — ' }),
            el('span', { class: 'answer-card__title', text: option.title }),
          ]),
          el('span', { class: 'answer-card__mark', 'aria-hidden': 'true' }, [
            el('span', { class: 'answer-card__stamp answer-card__stamp--correct', text: 'ВЕРНО' }),
          ]),
          el('span', { class: 'answer-card__reveal', hidden: true }),
        ],
      )
      cards.push(card)
      host.append(card)
    })
  }

  /** Открывает список вариантов (по кнопке или перед раскрытием ответа). */
  function show({ animate = true } = {}) {
    if (destroyed || shown) return false
    buildCards()
    shown = true
    host.hidden = false
    if (animate && !prefersReducedMotion() && cards.length) {
      gsap.fromTo(
        cards,
        { y: 14, autoAlpha: 0 },
        {
          y: 0,
          autoAlpha: 1,
          duration: 0.4,
          stagger: 0.06,
          ease: 'power2.out',
          clearProps: 'transform,opacity,visibility',
        },
      )
    }
    return true
  }

  function isShown() {
    return shown
  }

  function animateStamps() {
    if (prefersReducedMotion()) return
    const stamps = host.querySelectorAll(
      '.answer-card[data-correct] .answer-card__stamp--correct',
    )
    stamps.forEach((stamp) => {
      gsap.fromTo(
        stamp,
        { scale: 1.45, rotation: -14, opacity: 0.2 },
        { scale: 1, rotation: -5, opacity: 0.92, duration: 0.24, ease: 'back.out(2)' },
      )
    })
  }

  function expandCard(card, track, onExpand) {
    const revealEl = card.querySelector('.answer-card__reveal')
    const stampTarget = card.querySelector('.answer-card__mark')
    if (!revealEl) {
      if (typeof onExpand === 'function') onExpand()
      return
    }
    fillReveal(revealEl, track)
    revealEl.hidden = false
    card.dataset.revealed = 'true'
    if (prefersReducedMotion()) {
      gsap.set(revealEl, { height: 'auto', opacity: 1, clearProps: 'height' })
      if (typeof onExpand === 'function') onExpand()
      return
    }
    const duration = REVEAL_SECONDS
    gsap.fromTo(
      revealEl,
      { height: 0, opacity: 0 },
      {
        height: 'auto',
        opacity: 1,
        duration,
        ease: 'power3.out',
        clearProps: 'height',
        onComplete: () => {
          if (typeof onExpand === 'function' && !destroyed) onExpand()
        },
      },
    )
    if (stampTarget) {
      gsap.fromTo(
        stampTarget,
        { opacity: 0 },
        { opacity: 1, duration: Math.min(0.24, duration), ease: 'power2.out' },
      )
    }
  }

  /**
   * reveal({ correct, correctIndex, track, score, total, onExpand })
   * Показывает штамп правильного ответа, раскрывает карточку с фактом, объявляет результат.
   */
  function reveal(payload = {}) {
    if (destroyed) return
    const track = payload.track || null
    const correctIndex =
      payload.correctIndex != null
        ? payload.correctIndex
        : track && track.correctIndex != null
          ? track.correctIndex
          : null
    if (correctIndex == null) return
    if (!shown) show({ animate: false })
    const targetCard = cards[correctIndex]
    if (!targetCard) return

    targetCard.dataset.correct = '1'
    expandCard(targetCard, track, payload.onExpand)
    animateStamps()

    let message = payload.message
    if (!message && track) {
      const correctLine = `${track.artist} — ${track.title}`
      const totalSuffix =
        payload.total != null && payload.score != null
          ? ` Счёт ${payload.score} из ${payload.total}.`
          : ''
      if (payload.correct === true) message = `Верно. ${correctLine}.${totalSuffix}`
      else message = `Мимо. Правильный ответ — ${correctLine}.${totalSuffix}`
    }
    if (message) announce(message)
  }

  function reset() {
    if (destroyed) return
    shown = false
    host.hidden = true
    if (liveTimer) {
      clearTimeout(liveTimer)
      liveTimer = null
    }
    if (live) live.textContent = ''
    for (const card of cards) {
      delete card.dataset.correct
      delete card.dataset.revealed
      gsap.killTweensOf(card)
      const revealEl = card.querySelector('.answer-card__reveal')
      if (revealEl) {
        gsap.killTweensOf(revealEl)
        revealEl.hidden = true
        revealEl.style.height = ''
        revealEl.style.opacity = ''
        revealEl.replaceChildren()
      }
      const mark = card.querySelector('.answer-card__mark')
      if (mark) gsap.killTweensOf(mark)
      card.querySelectorAll('.answer-card__stamp').forEach((stamp) => gsap.killTweensOf(stamp))
    }
    // Возвращаем состояние «по умолчанию»: вариантов в DOM нет до нажатия «Подсказка».
    host.replaceChildren()
    cards.length = 0
    built = false
  }

  function destroy() {
    if (destroyed) return
    destroyed = true
    if (liveTimer) clearTimeout(liveTimer)
    liveTimer = null
    cleanups.forEach((fn) => {
      try {
        fn()
      } catch {
        // очистка не должна ломать размонтирование
      }
    })
    cleanups.length = 0
    cards.forEach((card) => {
      gsap.killTweensOf(card)
      const revealEl = card.querySelector('.answer-card__reveal')
      if (revealEl) gsap.killTweensOf(revealEl)
      card.querySelectorAll('.answer-card__stamp').forEach((stamp) => gsap.killTweensOf(stamp))
    })
  }

  return { show, reveal, reset, announce, isShown, destroy }
}
