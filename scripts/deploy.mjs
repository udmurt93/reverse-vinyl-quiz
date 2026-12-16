/**
 * Публикация production-сборки на GitHub Pages через ветку gh-pages.
 * Не требует дополнительных npm-зависимостей: только Node.js, git и Vite из devDependencies.
 *
 * Использование: npm run deploy
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PAGES_BRANCH = 'gh-pages'

function git(args, options = {}) {
  const result = spawnSync('git', args, { encoding: 'utf8', ...options })
  if (result.error) throw result.error
  if (result.status !== 0) {
    const details = [result.stderr, result.stdout].filter(Boolean).join('\n').trim()
    throw new Error(details || `git ${args.join(' ')} завершился с кодом ${result.status}`)
  }
  return (result.stdout || '').trim()
}

function hasGhAuth() {
  const result = spawnSync('gh', ['auth', 'status'], { stdio: 'ignore' })
  return !result.error && result.status === 0
}

console.log('1/3 Сборка проекта…')
await build({ root })

const distDir = join(root, 'dist')
const remote = git(['remote', 'get-url', 'origin'], { cwd: root })
const stage = mkdtempSync(join(tmpdir(), 'reverse-vinyl-quiz-pages-'))

try {
  console.log(`2/3 Подготовка ветки ${PAGES_BRANCH}…`)
  cpSync(distDir, stage, { recursive: true })
  // Отключает Jekyll на GitHub Pages, чтобы статика отдавалась как есть.
  writeFileSync(join(stage, '.nojekyll'), '')

  git(['init', '-b', PAGES_BRANCH], { cwd: stage })
  git(['add', '-A'], { cwd: stage })
  git(
    [
      '-c',
      'user.name=Reverse Vinyl Quiz Deploy',
      '-c',
      'user.email=deploy@users.noreply.github.com',
      'commit',
      '-m',
      `Deploy ${new Date().toISOString()}`,
    ],
    { cwd: stage },
  )

  console.log(`3/3 Публикация в ${remote}…`)
  const pushArgs = ['push', '--force', remote, `HEAD:${PAGES_BRANCH}`]
  const credentialArgs = hasGhAuth()
    ? ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential']
    : []
  const push = spawnSync('git', [...credentialArgs, ...pushArgs], {
    cwd: stage,
    stdio: 'inherit',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  })
  if (push.error) throw push.error
  if (push.status !== 0) {
    throw new Error(
      'Не удалось отправить ветку gh-pages. Проверьте доступ к репозиторию (git push или gh auth login).',
    )
  }
  console.log('Готово. GitHub Pages обновится в течение 1–2 минут.')
} finally {
  rmSync(stage, { recursive: true, force: true })
}
