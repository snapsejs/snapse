import { describe, expect, it } from 'vitest'
import { reported as reportedBy } from './lintTesting.ts'

const helpers = `import { compute, component, peek, type State } from 'snapse'
const load = async (v?: unknown) => { void v; return 1 }
const keep = (v: unknown) => v
const plain = (n: number) => n
const plainUnion = (v: number | boolean) => v
const stateUnion = (v: number | State<number>) => v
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
    expect(await reported('x = async () => { for (;;) { x = +s.count; await load() } }')).toEqual(['s.count'])
    expect(await reported('x = async () => { while (+s.flag) { x = +s.count; await load() } }'))
      .toEqual(['s.count'])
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

  it('allows reads after an await of a State whose value was already read before it', async () => {
    expect(await reported([
      'x = compute(async () => {',
      '  const before = +s.count + s.obj.a',
      '  const v = await load()',
      '  return v * s.count + s.obj.a + before',
      '})',
      'x = async () => {',
      '  const count = s.count',
      '  if (+count) await load(+count)',
      '  return +count',
      '}',
    ].join('\n'))).toEqual([])
  })

  it('allows a loop to repeat a read that its first iteration makes before any await', async () => {
    expect(await reported([
      'x = async () => { while (+s.count) await load() }',
      'x = async () => { for (let i = +s.count; i < s.count; i++) await load() }',
    ].join('\n'))).toEqual([])
  })

  it('reports a read after an await of a different State than the one read before it', async () => {
    expect(await reported('x = async () => { x = +s.count; await load(); return s.name + s.obj.a }'))
      .toEqual(['s.name', 's.obj.a'])
    expect(await reported('x = async () => { x = s.obj.a + 1; await load(); return `${s.obj}` }'))
      .toEqual(['s.obj'])
  })

  it('reports a read after an await whose earlier read might not have run', async () => {
    expect(await reported([
      'x = async () => {',
      '  if (s.flag) x = +s.count',
      '  x = s.flag ? s.name.length : 0',
      '  x = s.flag && +s.obj.a',
      '  try { x = s.people.length } catch { x = 0 }',
      '  await load()',
      '  return [+s.count, s.name.length, +s.obj.a, s.people.length]',
      '}',
    ].join('\n'))).toEqual(['s.count', 's.name', 's.obj.a', 's.people'])
    expect(await reported('x = async () => { x = [1].map(() => +s.count); await load(); return +s.count }'))
      .toEqual(['s.count'])
    expect(await reported([
      'x = async () => {',
      '  switch (+s.count) { case 1: x = s.name.length }',
      '  x ||= +s.obj.a',
      '  do { if (x) continue; x = s.people.length } while (!x)',
      '  await load()',
      '  return +s.count + s.name.length + s.obj.a + s.people.length',
      '}',
    ].join('\n'))).toEqual(['s.name', 's.obj.a', 's.people'])
  })

  it('reports a read after an await whose earlier read was itself after an await', async () => {
    expect(await reported([
      'x = async () => {',
      '  if (s.flag) await load()',
      '  x = +s.count',
      '  await load()',
      '  return +s.count',
      '}',
    ].join('\n'))).toEqual(['s.count', 's.count'])
  })

  it('reports a read after an await of a computed member, which cannot be matched', async () => {
    expect(await reported('x = async () => { x = +s[\'count\']; await load(); return +s[\'count\'] }'))
      .toEqual(['s[\'count\']'])
  })

  it('reports a read after an await whose earlier read only passed the State on', async () => {
    expect(await reported('x = async () => { keep(s.count); await load(); return +s.count }'))
      .toEqual(['s.count'])
  })

  it('reports a read after an await through a variable that may since have changed', async () => {
    expect(await reported([
      'let t = s',
      'x = async () => { x = +t.count; await load(); t = s; return +t.count }',
    ].join('\n'))).toEqual(['t.count'])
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

  it('judges a union parameter by whether it accepts a State', async () => {
    expect(await reported([
      'x = async () => {',
      '  await load()',
      '  x = plainUnion(s.count)',
      '  x = stateUnion(s.count)',
      '}',
    ].join('\n'))).toEqual(['s.count'])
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
