import { describe, expect, it } from 'vitest'
import { reported as reportedBy } from './lintTesting.ts'

const reported = (code: string) => reportedBy('no-untyped-awaited-state', `x = async () => {\n${code}\n}`)

describe('no-untyped-awaited-state', () => {
  it('reports an awaited primitive State whose value is kept without a plain type', async () => {
    expect(await reported('const v = await s.count\nx = v')).toEqual(['await s.count'])
    expect(await reported('x = await s.name')).toEqual(['await s.name'])
    expect(await reported('return await s.flag')).toEqual(['await s.flag'])
    expect(await reported('x = async () => await s.count')).toEqual(['await s.count'])
    expect(await reported('x = [await s.count]')).toEqual(['await s.count'])
    expect(await reported('const [a = await s.count] = [] as unknown[]\nx = a')).toEqual(['await s.count'])
    expect(await reported('x = { v: await s.count }')).toEqual(['await s.count'])
    expect(await reported('const same = <T>(v: T) => v\nx = same(await s.count)')).toEqual(['await s.count'])
  })

  it('reports an awaited State passed where a State is accepted', async () => {
    const code = 'const t = state({ other: 0 })\nt.other.set(await s.count)'
    expect(await reported(code)).toEqual(['await s.count'])
  })

  it('reports a property the plain value does not have', async () => {
    expect(await reported('(await s.count).set(1)')).toEqual(['await s.count'])
    expect(await reported('x = (await s.flag).not()')).toEqual(['await s.flag'])
    // A computed member cannot be checked, so only a plain type makes it safe
    expect(await reported('x = (await s.name)[0]')).toEqual(['await s.name'])
  })

  it('allows an await whose value is not used', async () => {
    expect(await reported('await s.count')).toEqual([])
  })

  it('allows an awaited primitive State given a plain type', async () => {
    expect(await reported([
      'const v: number = await s.count',
      'x = v',
      'x = (await s.count) as number',
      'const n = (v: number) => v',
      'x = n(await s.count)',
      'x = async (): Promise<string> => await s.name',
      'const { a = await s.count } = {} as { a?: number }',
      'x = a',
    ].join('\n'))).toEqual([])
  })

  it('allows converting uses and properties of the plain value', async () => {
    expect(await reported([
      'x = (await s.count) + 1',
      'x = `${await s.name}`',
      'if (await s.flag) x = 1',
      'x = (await s.name).length',
      'x = (await s.count).toFixed(1)',
    ].join('\n'))).toEqual([])
  })

  it('allows awaiting States whose type is already correct', async () => {
    expect(await reported([
      'const people = await s.people',
      'const obj = await s.obj',
      'x = [people, obj]',
    ].join('\n'))).toEqual([])
  })
})
