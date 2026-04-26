/**
 * Bounded-concurrency map: spawns up to `n` workers, each pulling the next
 * unclaimed index from `items` and invoking `worker(item)`. Preserves input
 * order in the result array.
 */
export async function runPool<T, R>(
  items: readonly T[],
  n: number,
  worker: (t: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const consume = async () => {
    while (true) {
      const i = next++
      if (i >= items.length) return
      out[i] = await worker(items[i])
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, consume),
  )
  return out
}
