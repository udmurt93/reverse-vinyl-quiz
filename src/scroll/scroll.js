import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'

gsap.registerPlugin(ScrollTrigger)

const lenis = new Lenis()

lenis.on('scroll', ScrollTrigger.update)

gsap.ticker.add((time) => {
  lenis.raf(time * 1000)
})

gsap.ticker.lagSmoothing(0)

export { gsap, ScrollTrigger, lenis }

export function scrollToId(id, options = {}) {
  const el = document.querySelector(id)
  if (!el) return
  lenis.scrollTo(el, {
    duration: 1.6,
    easing: (t) => 1 - Math.pow(1 - t, 3),
    ...options,
  })
}
