import { scrollToId } from '../scroll/scroll.js'
import { on } from './dom.js'

const START_DURATION = 1.6

/** CTA hero: разблокировка звука, подсказка, стартовый скролл. */
export function initHero(el, { audio, onStart } = {}) {
  if (!el) return { destroy() {} }

  const cta = el.querySelector('[data-hero-cta]')
  const hint = el.querySelector('[data-hero-hint]')
  const initialHint = hint ? hint.textContent : ''
  const cleanups = []
  let busy = false
  let destroyed = false

  async function handleClick() {
    if (busy || destroyed) return
    busy = true
    if (cta) cta.dataset.busy = 'true'

    let unlocked = false
    if (audio && typeof audio.unlock === 'function') {
      try {
        unlocked = Boolean(await audio.unlock())
      } catch {
        unlocked = false
      }
    }
    if (destroyed) return

    if (unlocked && audio && typeof audio.playNeedleDrop === 'function') {
      try {
        audio.playNeedleDrop()
      } catch {
        // звук не критичен для перехода
      }
    }

    if (hint) {
      hint.textContent = unlocked
        ? 'Звук включён. Опускаем иглу…'
        : 'Звук не включился — нажмите кнопку звука в шапке.'
    }
    if (hint) hint.dataset.state = unlocked ? 'ok' : 'locked'
    if (cta) {
      delete cta.dataset.busy
      cta.dataset.started = 'true'
    }
    el.dataset.started = 'true'

    if (typeof onStart === 'function') {
      try {
        onStart({ unlocked })
      } catch {
        // ошибка оркестрации не должна блокировать скролл
      }
    }

    scrollToId('#round-1', { duration: START_DURATION })
    busy = false
  }

  if (cta) {
    const off = on(cta, 'click', handleClick)
    cleanups.push(off)
  }

  function reset() {
    if (destroyed) return
    busy = false
    if (hint) {
      hint.textContent = initialHint
      delete hint.dataset.state
    }
    if (cta) {
      delete cta.dataset.busy
      delete cta.dataset.started
    }
    delete el.dataset.started
  }

  function destroy() {
    if (destroyed) return
    destroyed = true
    cleanups.forEach((fn) => fn())
    cleanups.length = 0
    if (hint) hint.textContent = initialHint
  }

  return { destroy, reset }
}
