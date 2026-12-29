/**
 * Pure filtering helpers for the Link Health panel (issue #92): simple wildcard matching (`*` and
 * `?`, never regex) and workspace/in-workspace folder scoping.
 */

function normPath(path: string): string {
  return path.replaceAll('\\', '/').replace(/\/+$/, '')
}

function normKey(path: string): string {
  return normPath(path).toLowerCase()
}

/**
 * Matches `text` against a simple wildcard pattern supporting `*` (any characters) and `?` (any
 * single character), case-insensitively. All regex metacharacters are escaped literally.
 */
export function matchesWildcard(text: string, rawPattern: string): boolean {
  const pattern = rawPattern.trim()
  if (pattern === '') return true
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replaceAll('*', '.*')
    .replaceAll('?', '.')
  const regex = new RegExp(escaped, 'i')
  return regex.test(text)
}

/** True when `path` lies inside workspace `root`. */
export function isUnderWorkspace(path: string, root: string): boolean {
  const p = normKey(path)
  const r = normKey(root)
  return p === r || p.startsWith(`${r}/`)
}

/** Relative POSIX path of `path` inside `root`, or null if outside `root`. */
export function relativeInsideWorkspace(path: string, root: string): string | null {
  const p = normPath(path)
  const r = normPath(root)
  const pk = p.toLowerCase()
  const rk = r.toLowerCase()
  if (pk === rk) return ''
  if (!pk.startsWith(`${rk}/`)) return null
  return p.slice(r.length + 1)
}

/**
 * True when `path` lies inside `relFolder` (a relative POSIX folder path like `docs/api`) within
 * workspace `root`. An empty `relFolder` matches every file in `root`.
 */
export function isUnderFolder(path: string, root: string, relFolder: string): boolean {
  const rel = relativeInsideWorkspace(path, root)
  if (rel === null) return false
  const folder = normPath(relFolder)
  if (folder === '') return true
  const rk = rel.toLowerCase()
  const fk = folder.toLowerCase()
  return rk === fk || rk.startsWith(`${fk}/`)
}

/**
 * Collects every unique relative folder path inside `root` that contains at least one file in
 * `paths` (including intermediate ancestor folders), sorted alphabetically.
 */
export function foldersInWorkspace(paths: readonly string[], root: string): string[] {
  const seen = new Set<string>()
  for (const path of paths) {
    const rel = relativeInsideWorkspace(path, root)
    if (rel === null || rel === '') continue
    const parts = rel.split('/')
    // Drop file name, keep every ancestor folder prefix.
    parts.pop()
    let acc = ''
    for (const part of parts) {
      if (part === '') continue
      acc = acc === '' ? part : `${acc}/${part}`
      seen.add(acc)
    }
  }
  return [...seen].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
}
