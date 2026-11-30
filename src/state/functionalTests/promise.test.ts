import { describe, expect, it } from 'vitest'
import { type State, compute, flush, peek, state, subscribe } from '@/index.js'
import { sleep } from '@/common/test/testUtil.js'

describe('promise states', () => {
  it('should handle async function promises', async () => {
    const f = async () => {
      await sleep(1)
      return 'ko'
    }
    const s = state({
      a: f(),
    })
    expect(peek(s.a)).toBe(undefined)
    await sleep(2)
    expect(peek(s.a)).toBe('ko')
  })

  it('should handle async function promises with sources', async () => {
    const f = async () => {
      const res = s.x * s.y
      await sleep(1)
      return res
    }
    const s = state({
      x: 1,
      y: 2,
      f,
    })
    const v = s.f()
    const unsubscribe = subscribe(v)
    expect(peek(v)).toBe(undefined)
    await sleep(2)
    expect(peek(v)).toBe(2)
    s.x.set(3)
    flush()
    expect(peek(v)).toBe(undefined)
    await sleep(2)
    expect(peek(v)).toBe(6)
    unsubscribe()
  })

  it('should handle async compute', async () => {
    const s = state({ x: 1, y: 2 })
    const u = compute(async () => {
      const res = s.x * s.y
      await sleep(1)
      return res
    })
    const unsubscribe = subscribe(u)
    expect(peek(u)).toBe(undefined)
    await sleep(2)
    expect(peek(u)).toBe(2)
    s.y.set(5)
    flush()
    expect(peek(u)).toBe(undefined)
    await sleep(2)
    expect(peek(u)).toBe(5)
    unsubscribe()
  })

  it('should handle async compute without sources', async () => {
    const u = compute(async () => {
      await sleep(1)
      return 'ko'
    })
    expect(peek(u)).toBe(undefined)
    await sleep(2)
    expect(peek(u)).toBe('ko')
  })

  it('should ignore results from superseded runs', async () => {
    const s = state({ delay: 5, value: 'slow' })
    const u = compute(async () => {
      const value = String(s.value)
      await sleep(s.delay)
      return value
    })
    const unsubscribe = subscribe(u)
    s.delay.set(1)
    s.value.set('fast')
    flush()
    await sleep(3)
    expect(peek(u)).toBe('fast')
    await sleep(5)
    expect(peek(u)).toBe('fast')
    unsubscribe()
  })

  it('should poison the state when the promise rejects', async () => {
    const s = state({ x: 1 })
    const u = compute(async () => {
      const x = peek(s.x)
      await sleep(1)
      if (x > 1) throw Error('boom')
      return x
    })
    const unsubscribe = subscribe(u)
    await sleep(2)
    expect(peek(u)).toBe(1)
    s.x.set(2)
    flush()
    await sleep(2)
    expect(() => String(peek(u))).toThrow('boom')
    unsubscribe()
  })
})

describe('awaiting promise states', () => {
  const HANG = Symbol('hang')
  // Awaits _x_, giving HANG instead if it does not settle within _ms_
  const settled = (x: unknown, ms = 100) => Promise.race([Promise.resolve(x), sleep(ms).then(() => HANG)])
  const delayed = <T>(v: T, ms = 1) => new Promise<T>(r => setTimeout(() => r(v), ms))
  const rejecting = (ms = 1) => new Promise<never>((_, reject) => setTimeout(() => reject(Error('boom')), ms))

  describe('while the promise is pending', () => {
    it('should resolve with the value of state(promise)', async () => {
      expect(await settled(state(delayed('ko')))).toBe('ko')
    })

    it('should resolve with the value of a member promise', async () => {
      expect(await settled(state({ a: delayed('ko') }).a)).toBe('ko')
    })

    it('should resolve with the value of a function call returning a promise', async () => {
      expect(await settled(state({ f: () => delayed('ko') }).f())).toBe('ko')
    })

    it('should resolve with the value of an async compute', async () => {
      expect(await settled(compute(() => delayed('ko')))).toBe('ko')
    })

    it('should resolve with the value of a re-run async compute', async () => {
      const s = state({ x: 1 })
      const u = compute(async () => {
        const x = s.x * 1
        await sleep(1)
        return x
      })
      const unsubscribe = subscribe(u)
      await sleep(3)
      s.x.set(2)
      flush()
      expect(peek(u)).toBe(undefined)
      expect(await settled(u)).toBe(2)
      unsubscribe()
    })

    it('should reject when the promise rejects', async () => {
      await expect(settled(state(rejecting()))).rejects.toThrow('boom')
      await expect(settled(compute(() => rejecting()))).rejects.toThrow('boom')
    })

    // A pending state already reads as undefined, so settling with undefined is not an update
    it('should not treat resolving to the pending value (undefined) as an update', async () => {
      expect(await settled(state(delayed(undefined)))).toBe(HANG)
      expect(await settled(compute(() => delayed(undefined)))).toBe(HANG)
      expect(await settled(compute(async () => {
        await sleep(1)
      }))).toBe(HANG)
    })

    it('should let callers await the raw promise by calling the unwrapped function', async () => {
      let done = false
      const s = state({
        save: async () => {
          await sleep(1)
          done = true
        },
      })
      expect(await settled(peek(s.save)())).toBe(undefined)
      expect(done).toBe(true)
    })

    // The state is updated a microtask after creation, which is after the await started
    it('should resolve when the promise was already resolved at creation', async () => {
      expect(await settled(state(Promise.resolve(1)))).toBe(1)
    })
  })

  describe('after the promise has settled', () => {
    it('should wait for the next update of state(promise)', async () => {
      const s = state(delayed('ko'))
      await sleep(3)
      expect(peek(s)).toBe('ko')
      expect(await settled(s)).toBe(HANG)
      const next = settled(s)
      s.set('pa')
      expect(await next).toBe('pa')
    })

    it('should treat a recompute of a function call result as the next update', async () => {
      const s = state({
        x: 1,
        f: async () => {
          const x = s.x * 1
          await sleep(1)
          return x
        },
      })
      const v = s.f()
      await sleep(3)
      expect(await settled(v)).toBe(HANG)
      const next = settled(v)
      s.x.set(2)
      // Going pending is the update
      expect(await next).toBe(undefined)
    })

    it('should resolve as pending when awaiting triggers a recompute', async () => {
      const s = state({ x: 1 })
      const u = compute(async () => {
        const x = s.x * 1
        await sleep(1)
        return x
      })
      await sleep(3)
      s.x.set(2)
      expect(await settled(u)).toBe(undefined)
    })
  })

  describe('types', () => {
    type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false

    it('should type a promise-backed state as a state of its settled value or undefined', () => {
      const _v1 = state(delayed('ko'))
      const _v2 = state({ a: delayed('ko') }).a
      const _v3 = state({ f: async () => 'ko' }).f()
      const _v4 = compute(async () => 'ko')
      const checks: [
        Equal<typeof _v1, State<string | undefined>>,
        Equal<typeof _v2, State<string | undefined>>,
        Equal<typeof _v3, State<string | undefined>>,
        Equal<typeof _v4, State<string | undefined>>,
      ] = [true, true, true, true]
      expect(checks).toBeDefined()
    })

    it('should accept a promise in set() only on a state whose type includes undefined', () => {
      const s = state<{ a: number | undefined, n: number }>({ a: 1, n: 1 })
      s.a.set(delayed(2))
      // @ts-expect-error - wrong value type
      s.a.set(delayed('x'))
      // @ts-expect-error - the state would read undefined while the promise is pending
      s.n.set(delayed(2))
      const t = state<number | undefined>(1)
      t.set(delayed(2))
      expect(peek(s.a)).toBe(undefined)
      expect(peek(t)).toBe(undefined)
    })
  })

  describe('setting a state to a promise', () => {
    it('should resolve with the value of the promise', async () => {
      const s = state<{ a: string | undefined }>({ a: 'x' })
      s.a.set(delayed('ko'))
      expect(await settled(s.a)).toBe('ko')
    })

    it('should unwrap the promise like state(promise) does', async () => {
      const s = state<{ a: string | undefined }>({ a: 'x' })
      s.a.set(delayed('ko'))
      expect(peek(s.a)).toBe(undefined)
      await sleep(3)
      expect(peek(s.a)).toBe('ko')
    })

    it('should treat going pending as an update', async () => {
      const s = state<{ a: string | undefined }>({ a: 'x' })
      const next = settled(s.a)
      s.a.set(delayed('ko'))
      expect(await next).toBe(undefined)
    })

    it('should notify subscribers of the resolved value', async () => {
      const s = state<{ a: string | undefined }>({ a: 'x' })
      const values: unknown[] = []
      const unsubscribe = subscribe(s.a, v => values.push(v))
      s.a.set(delayed('ko'))
      await sleep(3)
      flush()
      expect(values[values.length - 1]).toBe('ko')
      unsubscribe()
    })

    it('should let a later set win over a pending promise', async () => {
      const s = state<{ a: string | undefined }>({ a: 'x' })
      s.a.set(delayed('slow', 5))
      s.a.set('b')
      await sleep(8)
      expect(peek(s.a)).toBe('b')
    })

    it('should let a later promise win over a pending promise', async () => {
      const s = state<{ a: string | undefined }>({ a: 'x' })
      s.a.set(delayed('slow', 5))
      s.a.set(delayed('fast', 1))
      await sleep(3)
      expect(peek(s.a)).toBe('fast')
      await sleep(5)
      expect(peek(s.a)).toBe('fast')
    })

    it('should poison the state when the promise rejects', async () => {
      const s = state<{ a: string | undefined }>({ a: 'x' })
      s.a.set(rejecting())
      await sleep(3)
      expect(() => String(peek(s.a))).toThrow('boom')
    })

    it('should unwrap a promise assigned to a member state', async () => {
      const s = state<{ a: string | undefined }>({ a: 'x' })
      peek(s.a)
      s.a = delayed('ko') as unknown as typeof s.a
      expect(peek(s.a)).toBe(undefined)
      await sleep(3)
      expect(peek(s.a)).toBe('ko')
    })

    it('should let a set win over the pending promise of state(promise)', async () => {
      const s = state(delayed('slow', 5))
      s.set('b')
      await sleep(8)
      expect(peek(s)).toBe('b')
    })
  })
})
