import { CancelledError, QueryClient } from '@tanstack/query-core'
import { sleep } from '@tanstack/query-test-utils'
import { describe, expect, it, vi } from 'vitest'
import { executeMutation } from './utils'

describe('QueryClient.clear with multiple mutation scopes', () => {
  it('settles every queued mutation on clear and lets both scopes finish their running work', async () => {
    vi.useFakeTimers()
    try {
      const client = new QueryClient()
      const cache = client.getMutationCache()
      const start = (id: string, value: string, delay: number) => {
        const mutationFn = vi.fn<() => Promise<string>>(async () => {
          await sleep(delay)
          return value
        })
        const onError = vi.fn<() => void>()
        const onSettled = vi.fn<() => void>()
        const fulfilled = vi.fn<(data: unknown) => void>()
        const rejected = vi.fn<(error: unknown) => void>()
        void executeMutation(
          client,
          { scope: { id }, mutationFn, onError, onSettled },
          undefined,
        ).then(fulfilled, rejected)
        return { value, mutationFn, onError, onSettled, fulfilled, rejected }
      }

      const a = start('a', 'a1', 20)
      const a2 = start('a', 'a2', 1)
      const a3 = start('a', 'a3', 1)
      const b = start('b', 'b1', 10)
      const b2 = start('b', 'b2', 1)
      const queued = [a2, a3, b2]

      await vi.advanceTimersByTimeAsync(0)
      expect(cache.getAll().map((m) => m.state.isPaused)).toStrictEqual([
        false,
        true,
        true,
        false,
        true,
      ])
      expect(a.mutationFn).toHaveBeenCalledTimes(1)
      expect(b.mutationFn).toHaveBeenCalledTimes(1)

      client.clear()
      expect(cache.getAll()).toHaveLength(0)
      await vi.advanceTimersByTimeAsync(10)
      expect(b.fulfilled).toHaveBeenCalledWith('b1')
      expect(a.onSettled).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(20)
      await client.resumePausedMutations()
      await vi.advanceTimersByTimeAsync(0)

      for (const m of [a, b]) {
        expect(m.mutationFn).toHaveBeenCalledTimes(1)
        expect(m.fulfilled).toHaveBeenCalledExactlyOnceWith(m.value)
        expect(m.rejected).not.toHaveBeenCalled()
        expect(m.onError).not.toHaveBeenCalled()
        expect(m.onSettled).toHaveBeenCalledTimes(1)
      }
      for (const m of queued) {
        expect(m.mutationFn).not.toHaveBeenCalled()
        expect(m.fulfilled).not.toHaveBeenCalled()
        expect
          .soft(m.rejected, m.value)
          .toHaveBeenCalledExactlyOnceWith(expect.any(CancelledError))
        expect.soft(m.onError, m.value).toHaveBeenCalledTimes(1)
        expect.soft(m.onSettled, m.value).toHaveBeenCalledTimes(1)
      }
    } finally {
      vi.useRealTimers()
    }
  })
})
