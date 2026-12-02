import { describe, expect, it } from 'vitest'
import { reported as reportedBy } from './lintTesting.ts'

const helpers = "import type { MaybeState } from 'snapse'\n"
const reported = (code: string) => reportedBy('no-state-strict-equality', helpers + code)

describe('no-state-strict-equality', () => {
  it('reports a State compared with a value using === or !==', async () => {
    expect(await reported('x = s.name === \'a\'')).toEqual(['s.name'])
    expect(await reported('x = 2 !== s.count')).toEqual(['s.count'])
    expect(await reported('x = s.flag === true')).toEqual(['s.flag'])
  })

  it('reports a State compared with undefined or null, which it can never be', async () => {
    expect(await reported('x = s.count === undefined')).toEqual(['s.count'])
    expect(await reported('x = s.obj !== null')).toEqual(['s.obj'])
  })

  it('reports an optional State compared with a value, which it can never be', async () => {
    expect(await reported('x = s.maybe === 2')).toEqual(['s.maybe'])
  })

  it('allows a value that may be a State or a plain value, such as a MaybeState parameter', async () => {
    expect(await reported([
      'x = (n: MaybeState<number>) => n === 2',
      'x = (n: MaybeState<string>) => { switch (n) { case \'a\': x = 1 } }',
    ].join('\n'))).toEqual([])
  })

  it('reports a switch on a State with value cases, once', async () => {
    expect(await reported('switch (s.name) { case \'a\': x = 1; break; case \'b\': x = 2 }'))
      .toEqual(['s.name'])
  })

  it('allows comparing States with each other, which checks whether they are the same State', async () => {
    expect(await reported([
      'x = s.count === s.count',
      'x = s.name !== s.people[0]!.name',
      'x = (a: MaybeState<number>, b: MaybeState<number>) => a === b',
    ].join('\n'))).toEqual([])
  })

  it('allows a presence check on a State that may be undefined', async () => {
    expect(await reported([
      'x = s.maybe === undefined',
      'x = s.maybe === (null as null | undefined)',
      'x = (o?: MaybeState<number>) => o === undefined',
    ].join('\n'))).toEqual([])
  })

  it('allows a compared value, a loose comparison, and an unknown operand', async () => {
    expect(await reported([
      'x = +s.count === 2',
      'x = String(s.name) === \'a\'',
      'x = s.count == 2',
      'x = s.count === (x as unknown)',
      'switch (String(s.name)) { case \'a\': x = 1 }',
      'x = async () => await s.name === \'a\'',
    ].join('\n'))).toEqual([])
  })
})
