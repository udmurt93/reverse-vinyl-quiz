import { gsap, ScrollTrigger } from '../scroll/scroll.js'
import { el, prefersReducedMotion } from './dom.js'

function pad2(value) {
  return String(value).padStart(2, '0')
}

/** Вертикальный рейл 01–12, мобильная полоска прогресса и счёт в шапке. */
export function initProgressRail(
  railEl,
  { total = 12, mobileEl = null, scoreEl = null } = {},
) {
  const marks = []
  const answered = new Array(total).fill(null)
  let activeIndex = -1
  let score = 0
  let destroyed = false
  let scrollTimeline = null

  let railFill = null
  let mobileFill = null
  let mobileLabel = null
  let mobileTrack = null

  if (railEl) {
    railEl.replaceChildren()
    const track = el('span', { class: 'progress-rail__track', 'aria-hidden': 'true' })
    railFill = el('span', { class: 'progress-rail__fill' })
    track.append(railFill)
    const list = el('ol', { class: 'progress-rail__list' })
    for (let i = 0; i < total; i += 1) {
      const item = el('li', { class: 'progress-rail__item' })
      const mark = el(
        'a',
        {
          class: 'progress-rail__mark',
          href: `#round-${i + 1}`,
          'data-index': i,
          'aria-label': `Раунд ${i + 1}`,
        },
        [
          el('span', { class: 'progress-rail__num', text: pad2(i + 1) }),
          el('span', { class: 'progress-rail__dot', 'aria-hidden': 'true' }),
        ],
      )
      item.append(mark)
      list.append(item)
      marks.push(mark)
    }
    railEl.append(track, list)
  }

  if (mobileEl) {
    mobileEl.replaceChildren()
    mobileTrack = el('span', { class: 'mobile-progress__bar' })
    mobileFill = el('span', { class: 'mobile-progress__fill' })
    mobileTrack.append(mobileFill)
    mobileLabel = el('span', { class: 'mobile-progress__label', text: `01 / ${pad2(total)}` })
    mobileEl.append(mobileTrack, mobileLabel)
    mobileEl.removeAttribute('aria-hidden')
  }

  function updateMobileLabel() {
    if (!mobileLabel) return
    const shown = activeIndex >= 0 ? activeIndex + 1 : 1
    mobileLabel.textContent = `${pad2(shown)} / ${pad2(total)}`
  }

  function setActive(index) {
    if (destroyed) return
    activeIndex = Number.isInteger(index) ? index : -1
    marks.forEach((mark, i) => {
      const current = i === activeIndex
      if (current) {
        mark.dataset.current = 'true'
        mark.setAttribute('aria-current', 'step')
      } else {
        delete mark.dataset.current
        mark.removeAttribute('aria-current')
      }
    })
    updateMobileLabel()
  }

  function markAnswered(index, correct) {
    if (destroyed) return
    const mark = marks[index]
    if (!mark) return
    const status = correct ? 'correct' : 'wrong'
    answered[index] = status
    mark.dataset.status = status
  }

  function setScore(value, { animate = true } = {}) {
    if (destroyed) return
    score = Math.max(0, Number(value) || 0)
    if (!scoreEl) return
    scoreEl.textContent = String(score)
    if (!animate || prefersReducedMotion()) return
    gsap.killTweensOf(scoreEl)
    gsap.fromTo(
      scoreEl,
      { y: -5, opacity: 0.2, scaleY: 0.75 },
      {
        y: 0,
        opacity: 1,
        scaleY: 1,
        duration: 0.2,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
      },
    )
  }

  function reset() {
    if (destroyed) return
    for (let i = 0; i < answered.length; i += 1) answered[i] = null
    marks.forEach((mark) => {
      delete mark.dataset.status
      delete mark.dataset.current
      mark.removeAttribute('aria-current')
    })
    activeIndex = -1
    score = 0
    if (scoreEl) {
      gsap.killTweensOf(scoreEl)
      scoreEl.textContent = '0'
      gsap.set(scoreEl, { clearProps: 'transform,opacity' })
    }
    updateMobileLabel()
  }

  function buildScrollScrub() {
    if (!railFill && !mobileFill) return
    if (prefersReducedMotion()) {
      if (railFill) gsap.set(railFill, { scaleY: 1 })
      if (mobileFill) gsap.set(mobileFill, { scaleX: 1 })
      return
    }
    const tl = gsap.timeline({
      scrollTrigger: {
        trigger: document.documentElement,
        start: 'top top',
        end: 'bottom bottom',
        scrub: 0.3,
      },
    })
    if (railFill) {
      tl.fromTo(railFill, { scaleY: 0 }, { scaleY: 1, ease: 'none' }, 0)
    }
    if (mobileFill) {
      tl.fromTo(mobileFill, { scaleX: 0 }, { scaleX: 1, ease: 'none' }, 0)
    }
    scrollTimeline = tl
  }

  buildScrollScrub()
  updateMobileLabel()
  setActive(-1)
  if (scoreEl) scoreEl.textContent = '0'

  function destroy() {
    if (destroyed) return
    destroyed = true
    if (scrollTimeline) {
      if (scrollTimeline.scrollTrigger) scrollTimeline.scrollTrigger.kill()
      scrollTimeline.kill()
      scrollTimeline = null
    }
    if (scoreEl) gsap.killTweensOf(scoreEl)
    void ScrollTrigger
  }

  return { setActive, markAnswered, setScore, reset, destroy }
}
