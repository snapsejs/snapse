import { describe, expect, it } from 'vitest'
import { reported as reportedBy } from './lintTesting.ts'

const helpers = `import { compute, component, peek } from 'snapse'
const getPrice = state((id: number) => id * 2)
`
const reported = (code: string) => reportedBy('no-state-value-argument', helpers + code)

describe('no-state-value-argument', () => {
  it('reports the value of a State passed to a function State', async () => {
    expect(await reported('x = getPrice(+s.count)')).toEqual(['+s.count'])
    expect(await reported('x = getPrice(s.count + 1)')).toEqual(['s.count + 1'])
    expect(await reported('x = getPrice(Number(s.name))')).toEqual(['Number(s.name)'])
  })

  it('reports the value of a State passed to a State method', async () => {
    expect(await reported('x = s.count.is(+s.count)')).toEqual(['+s.count'])
    expect(await reported('x = s.name.is(`${s.name}x`)')).toEqual(['`${s.name}x`'])
  })

  it('reports it in a component body and an event handler, which are not tracked', async () => {
    expect(await reported([
      'x = component(() => {',
      '  x = () => getPrice(+s.count)',
      '  return getPrice(+s.count)',
      '})',
    ].join('\n'))).toEqual(['+s.count', '+s.count'])
  })

  it('allows a State, a computed State, or an intended snapshot', async () => {
    expect(await reported([
      'x = getPrice(s.count)',
      'x = getPrice(compute(() => s.count + 1))',
      'x = getPrice(peek(s.count))',
      'x = getPrice(2)',
      'x = s.count.is(s.count)',
    ].join('\n'))).toEqual([])
  })

  it('allows a value passed to state() or a plain function', async () => {
    const code = 'x = state(+s.count)\nconst plain = (n: number) => n\nx = plain(+s.count)'
    expect(await reported(code)).toEqual([])
  })

  it('allows values read inside a computation, which tracks them', async () => {
    expect(await reported([
      'x = compute(() => getPrice(+s.count))',
      'x = state({ f: () => getPrice(+s.count) })',
      'x = s.people.map(p => getPrice(+p.name.length))',
    ].join('\n'))).toEqual([])
  })
})
