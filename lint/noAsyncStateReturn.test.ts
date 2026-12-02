import { describe, expect, it } from 'vitest'
import { reported as reportedBy } from './lintTesting.ts'

const reported = (code: string) => reportedBy('no-async-state-return', code)

describe('no-async-state-return', () => {
  it('reports a primitive State returned from an async function', async () => {
    expect(await reported('x = async () => s.count')).toEqual(['s.count'])
    expect(await reported('x = async () => { return s.name }')).toEqual(['s.name'])
    expect(await reported('x = async function () { return s.flag }')).toEqual(['s.flag'])
    expect(await reported('async function g() { return s.flag }\nx = g')).toEqual(['s.flag'])
    expect(await reported('x = async () => s.flag.not()')).toEqual(['s.flag.not()'])
  })

  it('reports an array or function State returned from an async function', async () => {
    expect(await reported('x = async () => s.people')).toEqual(['s.people'])
    expect(await reported('const t = state({ f: () => 1 })\nx = async () => t.f')).toEqual(['t.f'])
  })

  it('reports a State behind a type assertion, which does not change the returned value', async () => {
    expect(await reported('x = async () => s.count as number')).toEqual(['s.count as number'])
    expect(await reported('x = async () => { return s.name as unknown as string }'))
      .toEqual(['s.name as unknown as string'])
  })

  it('allows a coerced value', async () => {
    expect(await reported([
      'x = async () => +s.count',
      'x = async () => String(s.name)',
      'x = async () => !!+s.flag',
    ].join('\n'))).toEqual([])
  })

  it('allows an awaited State, which is its plain value', async () => {
    expect(await reported('x = async (): Promise<number> => await s.count')).toEqual([])
  })

  it('allows an object State, which is not thenable', async () => {
    expect(await reported('x = async () => s.obj')).toEqual([])
  })

  it('reports a State passed to Promise.resolve', async () => {
    expect(await reported('x = Promise.resolve(s.count)')).toEqual(['s.count'])
    expect(await reported('x = Promise.resolve(s.people)')).toEqual(['s.people'])
    expect(await reported('x = Promise.resolve(s.count as number)')).toEqual(['s.count as number'])
  })

  it('allows a coerced value or an object State passed to Promise.resolve', async () => {
    expect(await reported('x = Promise.resolve(+s.count)\nx = Promise.resolve(s.obj)')).toEqual([])
  })

  it('reports a State returned from a promise\'s then or catch callback', async () => {
    const p = 'const p = Promise.resolve(1)\n'
    expect(await reported(p + 'x = p.then(() => s.count)')).toEqual(['s.count'])
    expect(await reported(p + 'x = p.then(function () { return s.name })')).toEqual(['s.name'])
    expect(await reported(p + 'x = p.then(undefined, () => s.flag)')).toEqual(['s.flag'])
    expect(await reported(p + 'x = p.catch(() => s.count)')).toEqual(['s.count'])
  })

  it('reports an async callback\'s State once', async () => {
    expect(await reported('x = Promise.resolve(1).then(async () => s.count)')).toEqual(['s.count'])
  })

  it('allows callbacks whose result does not resolve a promise', async () => {
    const p = 'const p = Promise.resolve(1)\n'
    expect(await reported([
      p + 'x = p.then(() => +s.count)',
      'x = p.finally(() => s.count)',
      'x = p.then(() => {',
      '  const g = () => s.count',
      '  return +g()',
      '})',
      'x = [1].map(() => s.count)',
      's.people.then(() => s.count)',
    ].join('\n'))).toEqual([])
  })

  it('allows a bare return in an async function', async () => {
    expect(await reported('x = async () => { return }')).toEqual([])
  })

  it('recognizes promise methods and resolve functions only by plain name', async () => {
    const p = 'const p = Promise.resolve(1)\n'
    expect(await reported([
      p + 'x = p[\'then\'](() => s.count)',
      'const r = { resolve: (v: unknown) => v }',
      'x = r[\'resolve\'](s.count)',
      'x = new Promise((...[resolve]: [(v: unknown) => void]) => resolve(s.count))',
    ].join('\n'))).toEqual([])
  })

  it('reports a State passed to a promise executor\'s resolve', async () => {
    expect(await reported('x = new Promise(resolve => resolve(s.count))')).toEqual(['s.count'])
    expect(await reported('x = new Promise(r => { setTimeout(() => r(s.name), 1) })')).toEqual(['s.name'])
    expect(await reported('x = new Promise<number>(function (done) { done(s.count as number) })'))
      .toEqual(['s.count as number'])
  })

  it('allows a coerced value, an object State, or a State passed to reject', async () => {
    expect(await reported([
      'x = new Promise(resolve => resolve(+s.count))',
      'x = new Promise(resolve => resolve(s.obj))',
      'x = new Promise((_, reject) => reject(s.count))',
      'x = new Promise(() => { x = s.count })',
    ].join('\n'))).toEqual([])
  })

  // Promise.withResolvers is newer than this project's lib: the snippets do not type-check, but the
  //   States in them are still typed
  it('reports a State passed to the resolve of Promise.withResolvers', async () => {
    const code = 'const { promise, resolve } = Promise.withResolvers()\nresolve(s.count)\nx = promise'
    expect(await reported(code)).toEqual(['s.count'])
    const renamed = 'const { resolve: done } = Promise.withResolvers()\ndone(s.name)'
    expect(await reported(renamed)).toEqual(['s.name'])
    expect(await reported('const r = Promise.withResolvers()\nr.resolve(s.flag)')).toEqual(['s.flag'])
  })

  it('allows a coerced value passed to the resolve of Promise.withResolvers', async () => {
    expect(await reported([
      'const { resolve } = Promise.withResolvers()',
      'resolve(+s.count)',
      'const r = Promise.withResolvers()',
      'r.resolve(+s.flag)',
      'const other = { resolve: (v: unknown) => v }',
      'other.resolve(s.flag)',
    ].join('\n'))).toEqual([])
  })

  it('allows a State returned from a function that is not async', async () => {
    expect(await reported([
      'x = () => s.count',
      'x = async () => {',
      '  const g = () => s.count',
      '  return +g()',
      '}',
    ].join('\n'))).toEqual([])
  })
})
