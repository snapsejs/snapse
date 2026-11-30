import { describe, expect, it } from 'vitest'
import { reported as reportedBy } from './lintTesting.ts'

const helpers = `import { compute, component, peek } from 'snapse'
const load = async (v?: unknown) => { void v; return 1 }
const keep = (v: unknown) => v
const plain = (n: number) => n
`
const reported = (code: string) => reportedBy('no-state-read-after-await', helpers + code)

describe('no-state-read-after-await', () => {
  it('reports a State read after an await in an async compute', async () => {
    expect(await reported('x = compute(async () => { await load(); return +s.count })')).toEqual(['s.count'])
  })

  it('reports the user\'s shape: an awaited value combined with a State', async () => {
    const code = 'const f = async () => { const v = await load(); return v * s.count }\nx = state({ f })'
    expect(await reported(code)).toEqual(['s.count'])
    expect(await reported('async function g() { const v = await load(); return v * s.count }\nx = g'))
      .toEqual(['s.count'])
  })

  it('reports every kind of value read after an await', async () => {
    expect(await reported([
      'x = async () => {',
      '  await load()',
      '  x = `${s.name}`',
      '  if (s.flag) x = 1',
      '  x = s.name.length',
      '  x = [1][s.count]',
      '  x = peek(s.count)',
      '  x = String(s.name)',
      '  x = plain(s.count)',
      '  x = s.flag && 1',
      '}',
    ].join('\n'))).toEqual([
      's.name', 's.flag', 's.name', 's.count', 's.count', 's.name', 's.count', 's.flag',
    ])
  })

  it('reports a member chain once, at the State whose value is used', async () => {
    expect(await reported('x = async () => { await load(); return s.obj.a + 1 }')).toEqual(['s.obj.a'])
  })

  it('reports a read in a callback created after an await', async () => {
    expect(await reported('x = async () => { await load(); return [1].map(() => +s.count) }'))
      .toEqual(['s.count'])
  })

  it('reports a read that a loop repeats after an await', async () => {
    expect(await reported('x = async () => { while (+s.count) await load() }')).toEqual(['s.count'])
    expect(await reported('x = async () => { for (;;) { x = +s.count; await load() } }')).toEqual(['s.count'])
    expect(await reported('x = async () => { for await (const v of [load()]) x = v + s.count }'))
      .toEqual(['s.count'])
  })

  it('allows reads before the first await, including in its operand', async () => {
    expect(await reported([
      'x = compute(async () => {',
      '  const factor = +s.count',
      '  return factor * await load(+s.count)',
      '})',
    ].join('\n'))).toEqual([])
  })

  it('allows a loop\'s iterated expression, which is evaluated once', async () => {
    expect(await reported('x = async () => { for (const p of s.people) await load(p) }')).toEqual([])
    expect(await reported('x = async () => { for (const v of [s.count + 1]) await load(v) }')).toEqual([])
  })

  it('allows writes after an await', async () => {
    expect(await reported([
      'x = async () => {',
      '  await load()',
      '  s.count.set(1)',
      '  s.obj = { a: 2 } as typeof s.obj',
      '}',
    ].join('\n'))).toEqual([])
  })

  it('allows a State used by reference after an await', async () => {
    expect(await reported([
      'x = async () => {',
      '  await load()',
      '  keep(s.count)',
      '  x = s.flag.not()',
      '  x = s.obj.a',
      '  return s.obj',
      '}',
    ].join('\n'))).toEqual([])
  })

  it('allows functions that are not async, and judges nested async ones by their own awaits', async () => {
    expect(await reported([
      'x = () => +s.count',
      'x = async () => {',
      '  const inner = async () => +s.count',
      '  await load()',
      '  return inner',
      '}',
      'x = async () => {',
      '  await load()',
      '  return async () => { const v = +s.count; return v + await load() }',
      '}',
    ].join('\n'))).toEqual([])
  })

  it('allows reads after an await in a component body, which is never tracked', async () => {
    expect(await reported([
      'x = component(async () => { await load(); return +s.count })',
      'x = component(async function () { await load(); return [1].map(() => +s.count) })',
    ].join('\n'))).toEqual([])
  })

  it('judges an async function inside a component by its own awaits', async () => {
    expect(await reported([
      'x = component(async () => {',
      '  await load()',
      '  const handler = async () => { await load(); x = +s.count }',
      '  return handler',
      '})',
    ].join('\n'))).toEqual(['s.count'])
  })
})
