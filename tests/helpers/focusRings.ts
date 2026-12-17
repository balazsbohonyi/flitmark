/**
 * The classes inside `root` that would draw a focus ring: a `focus:` or `focus-visible:` ring width
 * other than zero, a `focus:`/`focus-visible:` border in the ring color, or an outline that is not
 * `none`. Colors alone (`ring-ring/50`) draw nothing without a width, so they are not listed.
 */
export function focusRingClasses(root: Element): string[] {
  const found: string[] = []
  for (const element of [root, ...root.querySelectorAll('*')]) {
    const classes = (element.getAttribute('class') ?? '').split(/\s+/)
    for (const name of classes) {
      const ring = /^(?:[\w-]+:)*focus(?:-visible|-within)?:ring(?:-(\d+))?$/.exec(name)
      if (ring !== null && ring[1] !== '0') found.push(name)
      else if (/^(?:[\w-]+:)*focus(?:-visible|-within)?:border-ring$/.test(name)) found.push(name)
      else if (/^(?:[\w-]+:)*focus(?:-visible|-within)?:outline(?!-none)(?:-|$)/.test(name)) {
        found.push(name)
      }
    }
  }
  return found
}
