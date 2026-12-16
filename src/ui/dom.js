/** Микро-хелперы для UI-модулей. */

/** Создаёт элемент с атрибутами и детьми (строка или Node). */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue
    if (key === 'class') node.className = value
    else if (key === 'dataset') Object.assign(node.dataset, value)
    else if (key === 'text') node.textContent = value
    else if (key === 'html') node.innerHTML = value
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value)
    } else if (value === true) node.setAttribute(key, '')
    else node.setAttribute(key, String(value))
  }
  const list = Array.isArray(children) ? children : [children]
  for (const child of list) {
    if (child == null || child === false) continue
    node.append(child instanceof Node ? child : document.createTextNode(String(child)))
  }
  return node
}

/** Добавляет обработчик и возвращает функцию отписки. */
export function on(target, type, handler, options) {
  if (!target || typeof target.addEventListener !== 'function') return () => {}
  target.addEventListener(type, handler, options)
  return () => {
    try {
      target.removeEventListener(type, handler, options)
    } catch {
      // цель уже недоступна
    }
  }
}

/** Системная настройка уменьшенного движения. */
export function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Экранирование текста для HTML-шаблонов. */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
