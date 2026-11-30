import { beforeEach, describe, expect, it } from 'vitest'
import { isState, peek, state } from '@/index.js'
import { sleep } from '@/common/test/testUtil.js'

describe('thenable state', () => {
  let updates = <unknown[]>[]
  beforeEach(() => {
    updates = []
  })

  it('should be possible to await state changes', async () => {
    const s = state({
      a: 'lax',
      updated: false,
    })
    const f = async () => {
      const v: string = await s.a
      updates.push(v)
      s.updated.set(true)
    }
    f()
    setTimeout(() => s.a.set('pax'), 0)
    const v: boolean = await s.updated
    updates.push(v)
    expect(updates).toStrictEqual(['pax', true])
  })

  it('should handle awaiting boolean state changes', async () => {
    const s = state({
      loading: true,
      ready: false,
      proceed: false,
    })

    setTimeout(async () => {
      s.loading.set(false)
      await s.proceed
      s.ready.set(true)
    }, 0)

    const loadingResult: boolean = await s.loading
    s.proceed.set(true)
    const readyResult: boolean = await s.ready

    expect(loadingResult).toBe(false)
    expect(readyResult).toBe(true)
  })

  it('should await numeric state changes', async () => {
    const s = state({
      progress: 0,
      complete: false,
    })

    const progressUpdater = async () => {
      await s.progress
      updates.push('started')
      await s.progress
      updates.push('halfway')
      s.complete.set(true)
    }

    progressUpdater()
    setTimeout(() => {
      s.progress.set(25)
      setTimeout(() => s.progress.set(50), 0)
    }, 0)

    await s.complete
    expect(updates).toStrictEqual(['started', 'halfway'])
  })

  it('should handle concurrent awaits on same state', async () => {
    const s = state({
      value: 'initial',
      count: 0,
      waiter1Done: false,
      waiter2Done: false,
    })

    const waiter1 = async () => {
      const v: string = await s.value
      updates.push(`waiter1: ${v}`)
      s.waiter1Done.set(true)
    }

    const waiter2 = async () => {
      const v: string = await s.value
      updates.push(`waiter2: ${v}`)
      s.waiter2Done.set(true)
    }

    waiter1()
    waiter2()

    setTimeout(() => s.value.set('changed'), 0)

    await Promise.all([s.waiter1Done, s.waiter2Done])

    expect(updates).toHaveLength(2)
    expect(updates).toContain('waiter1: changed')
    expect(updates).toContain('waiter2: changed')
  })

  it('should subscribe to awaited values', async () => {
    const s = state('a')
    const t = s.toUpperCase()
    let updated = false
    const wait = async () => {
      await t
      updated = true
    }
    s.set('b')
    await wait()
    expect(updated).toBe(true)
  })
})

describe('thenable state by state type', () => {
  const HANG = Symbol('hang')
  // Awaits _x_, giving HANG instead if it does not settle within _ms_
  const settled = (x: unknown, ms = 100) => Promise.race([Promise.resolve(x), sleep(ms).then(() => HANG)])

  it('should wake an await started earlier in the same tick as a set', async () => {
    const s = state({ x: 1 })
    const next = settled((async (): Promise<number> => await s.x)())
    s.x.set(45)
    expect(await next).toBe(45)
  })

  it('should wake a Promise.race on a state set in the same tick', async () => {
    const s = state({ x: 1 })
    const next = settled(s.x)
    s.x.set(45)
    expect(await next).toBe(45)
  })

  it('should not be woken by a set made after the await returns', async () => {
    const s = state({ x: 1 })
    const run = async () => {
      await s.x
      s.x.set(45)
      return 'set'
    }
    expect(await settled(run())).toBe(HANG)
    expect(peek(s.x)).toBe(1)
  })

  it('should await the next update of a function state', async () => {
    const s = state((): number => 1)
    expect(await settled(s)).toBe(HANG)
    const next = settled(s)
    s.set(() => 2)
    const v = await next as () => number
    expect(isState(v)).toBe(false)
    expect(v()).toBe(2)
  })

  it('should await the next update of a function member state', async () => {
    const s = state({ f: (): number => 1 })
    expect(await settled(s.f)).toBe(HANG)
    const next = settled(s.f)
    s.f.set(() => 2)
    const v = await next as () => number
    expect(v()).toBe(2)
  })

  it('should not make POJO states thenable', async () => {
    const s = state({ a: 1, m: { b: 2 } })
    const v = await settled(s)
    expect(isState(v)).toBe(true)
    expect(peek(v)).toStrictEqual(peek(s))
    const m = await settled(s.m)
    expect(isState(m)).toBe(true)
    expect(peek(m)).toStrictEqual({ b: 2 })
  })

  // Type-only: never called
  const _typeChecks = async () => {
    type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false
    const _f = await state((): number => 1)
    const _arr = await state([1, 2])
    // A POJO state is not thenable, so awaiting gives the state itself
    const pojo = await state({ a: 1 })
    pojo.set({ a: 2 })
    // TypeScript does not treat primitive states (number & {...}) as thenable, so this stays the state type
    // eslint-disable-next-line snapse/no-untyped-awaited-state -- checks the type TypeScript gives
    const _x = await state({ x: 1 }).x
    const checks: [Equal<typeof _f, () => number>, Equal<typeof _arr, number[]>, Equal<typeof _x, number>]
      = [true, true, false]
    return checks
  }

  it('should not make class instance states thenable', async () => {
    const s = state(new Date(0))
    const v = await settled(s)
    expect(isState(v)).toBe(true)
  })
})
