/**
 * Runs `work` once the frame that shows what the page holds now is out, and returns a way to call it
 * off. The first animation callback runs before that frame is drawn, so the work waits for the
 * second. In a hidden window there are no frames, and the work waits until it shows.
 */
export function afterFrame(work: () => void): () => void {
  let handle = requestAnimationFrame(() => {
    handle = requestAnimationFrame(work)
  })
  return () => {
    cancelAnimationFrame(handle)
  }
}
