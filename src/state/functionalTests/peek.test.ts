import { describe, expect, it } from 'vitest'
import { compute, peek, state } from '@/index.js'

describe('peek', () => {
  it('should extract value from states', () => {
    const s = state([1, 2, 3, 4])
    const t = s.map(n => n * 2)
    const f = () => 42
    expect(peek(s[2])).toBe(3)
    expect(peek(peek(s)[2])).toBe(3)
    expect(peek(t[2])).toBe(6)
    expect(peek(peek(t)[2])).toBe(6)
    expect(peek(1)).toBe(1)
    expect(peek(undefined)).toBe(undefined)
    expect(peek(null)).toBe(null)
    expect(peek({ a: 1 })).toStrictEqual({ a: 1 })
    expect(peek('hello')).toBe('hello')
    expect(peek(true)).toBe(true)
    expect(peek(f)).toBe(f)
  })

  it('should type the value of union and nullable states', () => {
    type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false
    const s = state({
      u: 'x' as string | undefined, nl: null as string | null, nu: 1 as number | undefined,
      bu: true as boolean | undefined, mix: 1 as number | string, au: [1] as number[] | undefined,
      ou: { k: 1 } as { k: number } | undefined, n: 1, b: true, arr: [1], o: { k: 1 }, f: (x: number) => x,
    })
    const u = peek(s.u), nl = peek(s.nl), nu = peek(s.nu), bu = peek(s.bu), mix = peek(s.mix)
    const au = peek(s.au), ou = peek(s.ou), pending = peek(compute(async () => 'ko'))
    const n = peek(s.n), b = peek(s.b), arr = peek(s.arr), o = peek(s.o), fn = peek(s.f), raw = peek(3)
    const checks: [
      Equal<typeof u, string | undefined>, Equal<typeof nl, string | null>,
      Equal<typeof nu, number | undefined>,
      Equal<typeof bu, boolean | undefined>, Equal<typeof mix, number | string>,
      Equal<typeof au, number[] | undefined>, Equal<typeof ou, { k: number } | undefined>,
      Equal<typeof pending, string | undefined>, Equal<typeof n, number>, Equal<typeof b, boolean>,
      Equal<typeof arr, number[]>, Equal<typeof o, { k: number }>, Equal<typeof fn, (x: number) => number>,
      Equal<typeof raw, 3>,
    ] = [true, true, true, true, true, true, true, true, true, true, true, true, true, true]
    expect(checks).toBeDefined()
    expect([u, nl, nu, bu, mix, au, ou, pending, n, b, arr, o, raw]).toStrictEqual(
      ['x', null, 1, true, 1, [1], { k: 1 }, undefined, 1, true, [1], { k: 1 }, 3])
    expect(fn(2)).toBe(2)
  })
})
