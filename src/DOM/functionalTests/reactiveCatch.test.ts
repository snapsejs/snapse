import { beforeEach, describe, expect, it } from 'vitest'
import { setupDOM } from './common/dom.js'
import { SnapseRoot, component, compute, flush, state } from '@/index.js'
import { button, div } from '@/DOM/elements/DOMElements.js'
import { sleep } from '@/common/test/testUtil.js'
import type { RenderError } from '@/DOM/util/RenderError.js'

describe('reactive-update error handling', () => {
  beforeEach(() => setupDOM())

  it('catches an error raised by a compute() recomputation, not by the state.set() that triggered it', () => {
    const productCount = state(1)
    const totalCount = state(10)
    const averagePrice = compute(() => {
      if (+productCount === 0) throw new Error('division by zero')
      return +totalCount / +productCount
    })
    let captured: RenderError | undefined
    const Fallback = component(({ renderError }) => {
      captured = renderError
      return div('fallback: ', (renderError!.cause as Error).message)
    })
    const App = component(() => div('price: ', averagePrice))
    SnapseRoot(App().catch(Fallback()))
    flush()
    expect(document.body.textContent).toBe('price: 10')

    productCount.set(0)
    expect(() => flush()).not.toThrow()
    expect(document.body.textContent).toBe('fallback: division by zero')
    expect(captured!.cause).toBeInstanceOf(Error)

    productCount.set(2)
    captured!.reset()
    expect(document.body.textContent).toBe('price: 5')
  })

  it('isolates a reactive error with no .catch(): uncaught, but does not block other updates', () => {
    const risky = state(1)
    const computed = compute(() => {
      if (+risky === 0) throw new Error('boom')
      return +risky
    })
    const other = state('idle')
    const App = component(() => div('v: ', computed))
    const Sibling = component(() => div('s: ', other))
    SnapseRoot(App(), Sibling())
    flush()
    expect(document.body.textContent).toBe('v: 1s: idle')

    const microtasks: (() => void)[] = []
    const originalQueueMicrotask = globalThis.queueMicrotask
    globalThis.queueMicrotask = (fn: () => void) => {
      microtasks.push(fn)
    }
    try {
      risky.set(0)
      other.set('active')
      expect(() => flush()).not.toThrow()
    } finally {
      globalThis.queueMicrotask = originalQueueMicrotask
    }
    // The unrelated sibling's update still applied, even though `computed`'s update had no
    // .catch() ancestor to bubble to.
    expect(document.body.textContent).toContain('s: active')
    expect(microtasks.length).toBeGreaterThanOrEqual(1)
    expect(() => microtasks.forEach(fn => fn())).toThrow('boom')
  })

  it('isolates an error thrown directly by a DOM event handler, without blocking other updates', () => {
    const other = state('idle')
    const App = component(() => div(
      button({
        click: () => {
          throw new Error('handler boom')
        },
      }, 'break'),
      div('s: ', other),
    ))
    SnapseRoot(App())
    flush()

    const errors: unknown[] = []
    window.addEventListener('error', e => {
      // Prevents jsdom's default handling, which would otherwise also print this expected
      //   error to the console (per spec, an unhandled "error" event logs to the console -
      //   preventDefault() marks it handled, same as a real browser's window.onerror).
      e.preventDefault()
      errors.push((e as ErrorEvent).error)
    })
    const btn = document.querySelector('button')!
    // The listener dispatch machinery (jsdom, and real browsers per spec) reports a thrown
    //   exception as an uncaught "error" event rather than letting it propagate out of .click().
    expect(() => btn.click()).not.toThrow()
    expect(errors).toHaveLength(1)
    expect((errors[0] as Error).message).toBe('handler boom')

    other.set('active')
    flush()
    expect(document.body.textContent).toContain('s: active')
  })

  it('turns a rejected async promise into a catchable error, not a stuck .or() fallback', async () => {
    const Async = component(async () => {
      await sleep(1)
      throw new Error('fetch failed')
    })
    let captured: RenderError | undefined
    const Fallback = component(({ renderError }) => {
      captured = renderError
      return div('fallback: ', (renderError!.cause as Error).message)
    })
    const App = component(() => div(Async().or('loading')))
    SnapseRoot(App().catch(Fallback()))
    flush()
    expect(document.body.textContent).toBe('loading')

    await sleep(2)
    expect(() => flush()).not.toThrow()
    expect(document.body.textContent).toBe('fallback: fetch failed')
    expect(captured!.cause).toBeInstanceOf(Error)
  })

  it('bubbles a poisoned generic attribute value to the nearest .catch()', () => {
    const trigger = state(1)
    const titleValue = compute(() => {
      if (+trigger === 0) throw new Error('bad title')
      return 'ok'
    })
    const Fallback = component(({ renderError }) => div('fallback: ', (renderError!.cause as Error).message))
    const App = component(() => div({ title: titleValue }, 'content'))
    SnapseRoot(App().catch(Fallback()))
    flush()
    expect(document.body.textContent).toBe('content')

    trigger.set(0)
    expect(() => flush()).not.toThrow()
    expect(document.body.textContent).toBe('fallback: bad title')
  })

  it('bubbles a poisoned class value to the nearest .catch()', () => {
    const trigger = state(1)
    const classValue = compute(() => {
      if (+trigger === 0) throw new Error('bad class')
      return 'ok-class'
    })
    const Fallback = component(({ renderError }) => div('fallback: ', (renderError!.cause as Error).message))
    const App = component(() => div({ class: classValue }, 'content'))
    SnapseRoot(App().catch(Fallback()))
    flush()
    expect(document.body.textContent).toBe('content')

    trigger.set(0)
    expect(() => flush()).not.toThrow()
    expect(document.body.textContent).toBe('fallback: bad class')
  })

  it('bubbles a poisoned individual class-map value to the nearest .catch()', () => {
    const trigger = state(1)
    const activeFlag = compute(() => {
      if (+trigger === 0) throw new Error('bad flag')
      return true
    })
    const Fallback = component(({ renderError }) => div('fallback: ', (renderError!.cause as Error).message))
    const App = component(() => div({ class: { active: activeFlag } }, 'content'))
    SnapseRoot(App().catch(Fallback()))
    flush()
    expect(document.body.textContent).toBe('content')

    trigger.set(0)
    expect(() => flush()).not.toThrow()
    expect(document.body.textContent).toBe('fallback: bad flag')
  })

  it('calls a plain-function fallback with the RenderError on a reactive error', () => {
    const trigger = state(1)
    const risky = compute(() => {
      if (+trigger === 0) throw new Error('boom')
      return +trigger
    })
    const App = component(() => div('v: ', risky))
    SnapseRoot(App().catch((e: RenderError) => `handled: ${(e.cause as Error).message}`))
    flush()
    expect(document.body.textContent).toBe('v: 1')

    trigger.set(0)
    expect(() => flush()).not.toThrow()
    expect(document.body.textContent).toBe('handled: boom')
  })

  it('rethrows a reactive error to an outer .catch(), invoking but not mounting its fallback', () => {
    const trigger = state(1)
    const risky = compute(() => {
      if (+trigger === 0) throw new Error('boom')
      return +trigger
    })
    const calls: RenderError[] = []
    const App = component(() => div('v: ', risky))
    const Inner = component(() => App().catch('inner handled'))
    SnapseRoot(Inner().catch((e: RenderError) => {
      calls.push(e)
      return 'outer handled'
    }))
    flush()
    trigger.set(0)
    expect(() => flush()).not.toThrow()
    expect(document.body.textContent).toBe('inner handled')
    expect(calls).toHaveLength(1)
    expect(calls[0]!.fallbackRendered).toBe(true)
  })

  it('stops an outer .catch() from firing on a reactive error once stopPropagation() is called', () => {
    const trigger = state(1)
    const risky = compute(() => {
      if (+trigger === 0) throw new Error('boom')
      return +trigger
    })
    let outerCalls = 0
    const App = component(() => div('v: ', risky))
    const Inner = component(() => App().catch((e: RenderError) => {
      e.stopPropagation()
      return 'inner handled'
    }))
    SnapseRoot(Inner().catch(() => {
      outerCalls++
      return 'outer handled'
    }))
    flush()
    trigger.set(0)
    expect(() => flush()).not.toThrow()
    expect(document.body.textContent).toBe('inner handled')
    expect(outerCalls).toBe(0)
  })

  it('leaves fallbackRendered false and lets an outer .catch() replace the UI when the inner '
    + 'fallback function returns nullish on a reactive error', () => {
    const trigger = state(1)
    const risky = compute(() => {
      if (+trigger === 0) throw new Error('boom')
      return +trigger
    })
    const App = component(() => div('v: ', risky))
    const Inner = component(() => App().catch(() => null))
    SnapseRoot(Inner().catch((e: RenderError) => {
      expect(e.fallbackRendered).toBe(false)
      return 'outer handled'
    }))
    flush()
    trigger.set(0)
    expect(() => flush()).not.toThrow()
    expect(document.body.textContent).toBe('outer handled')
  })
})

describe('.catch() directly on an element or root (reactive-time)', () => {
  beforeEach(() => setupDOM())

  it('replaces the whole element (not just its children) when a child throws on recompute', () => {
    const trigger = state(1)
    const risky = compute(() => {
      if (+trigger === 0) throw new Error('boom')
      return +trigger
    })
    SnapseRoot(div('v: ', risky).catch('Error'))
    flush()
    expect(document.body.textContent).toBe('v: 1')

    trigger.set(0)
    expect(() => flush()).not.toThrow()
    expect(document.body.textContent).toBe('Error')
    expect(document.querySelector('div')).toBeNull()
  })

  it('self-catches an attribute that only starts throwing on a later recompute', () => {
    const trigger = state(1)
    const title = compute(() => {
      if (+trigger === 0) throw new Error('bad title')
      return 'ok'
    })
    SnapseRoot(div({ title }, 'content').catch('Error'))
    flush()
    expect(document.body.textContent).toBe('content')

    trigger.set(0)
    expect(() => flush()).not.toThrow()
    expect(document.body.textContent).toBe('Error')
    expect(document.querySelector('div')).toBeNull()
  })

  it('does not notify an outer .catch() once a self-catch calls stopPropagation()', () => {
    const trigger = state(1)
    const title = compute(() => {
      if (+trigger === 0) throw new Error('bad title')
      return 'ok'
    })
    let outerCalls = 0
    const Inner = component(() => div({ title }, 'content').catch((e: RenderError) => {
      e.stopPropagation()
      return 'Error'
    }))
    SnapseRoot(Inner().catch(() => {
      outerCalls++
      return 'outer handled'
    }))
    flush()
    trigger.set(0)
    expect(() => flush()).not.toThrow()
    expect(document.body.textContent).toBe('Error')
    expect(outerCalls).toBe(0)
  })

  it('reset() rebuilds an element .catch() boundary after an error from a reactive update', () => {
    const productCount = state(1)
    const averagePrice = compute(() => {
      if (+productCount === 0) throw new Error('division by zero')
      return 10 / +productCount
    })
    let captured: RenderError | undefined
    SnapseRoot(div(div('price: ', averagePrice).catch(e => {
      captured = e
      return div('fallback')
    }), 'tail'))
    flush()
    expect(document.body.textContent).toBe('price: 10tail')

    productCount.set(0)
    flush()
    expect(document.body.textContent).toBe('fallbacktail')

    productCount.set(2)
    captured!.reset()
    expect(document.body.textContent).toBe('price: 5tail')
    productCount.set(5)
    flush()
    expect(document.body.textContent).toBe('price: 2tail')
  })

  it('reset() right after fixing the argument of a rejected promise State retries with it', async () => {
    const api = state({
      getPrice: async (product: string) => {
        const name = String(product)
        await sleep(0)
        if (name === 'Babelfish') throw new Error(`${name} not found`)
        return name.length
      },
      getRate: async (currency: string) => {
        const code = String(currency)
        await sleep(0)
        return code.length * 10
      },
    })
    const s = state({ product: 'Piano', currency: 'EUR' })
    const price = api.getPrice(s.product)
    const rate = api.getRate(s.currency)
    // Reading the stale rejected price refreshes it to pending (undefined) while it is coerced
    const total = compute(() => +price && +rate ? +price * +rate : undefined)
    let captured: RenderError | undefined
    SnapseRoot(div('total: ', total.or('loading')).catch(e => {
      captured = e
      return div(String((e.cause as Error).message))
    }))
    flush()
    await sleep(5)
    flush()
    expect(document.body.textContent).toBe('total: 150')

    s.product.set('Babelfish')
    flush()
    await sleep(5)
    flush()
    expect(document.body.textContent).toBe('Babelfish not found')

    s.product.set('Bicycle')
    captured!.reset()
    expect(document.body.textContent).toBe('total: loading')
    await sleep(5)
    flush()
    expect(document.body.textContent).toBe('total: 210')
  })
})

describe('automatic reset when the poisoned State recovers', () => {
  beforeEach(() => setupDOM())

  const divider = (initial = 1) => {
    const count = state(initial)
    const average = compute(() => {
      if (+count === 0) throw new Error('division by zero')
      if (+count < 0) throw new Error('negative count')
      return 10 / +count
    })
    return { count, average }
  }

  it('replaces the fallback with the original content once the failing compute recovers', () => {
    const { count, average } = divider()
    let builds = 0
    const App = component(() => {
      builds++
      return div('price: ', average)
    })
    SnapseRoot(App().catch(e => div('fallback: ', (e.cause as Error).message)))
    flush()
    count.set(0)
    flush()
    expect(document.body.textContent).toBe('fallback: division by zero')

    count.set(2)
    flush()
    expect(document.body.textContent).toBe('price: 5')
    count.set(5)
    flush()
    expect(document.body.textContent).toBe('price: 2')
    expect(builds).toBe(2)
  })

  it('re-renders the fallback when the State fails again with a different error', () => {
    const { count, average } = divider()
    SnapseRoot(div('price: ', average).catch(e => div('fallback: ', (e.cause as Error).message)))
    flush()
    count.set(0)
    flush()
    expect(document.body.textContent).toBe('fallback: division by zero')
    count.set(-1)
    flush()
    expect(document.body.textContent).toBe('fallback: negative count')
    count.set(1)
    flush()
    expect(document.body.textContent).toBe('price: 10')
  })

  it('does not retry while the State keeps failing with the very same error object', () => {
    const notPositive = new Error('count must be positive')
    const count = state(1)
    const average = compute(() => {
      if (+count <= 0) throw notPositive
      return 10 / +count
    })
    let fallbacks = 0
    SnapseRoot(div('price: ', average).catch(() => {
      fallbacks++
      return 'fallback'
    }))
    flush()
    count.set(0)
    flush()
    expect(fallbacks).toBe(1)
    count.set(-1)
    flush()
    expect(document.body.textContent).toBe('fallback')
    expect(fallbacks).toBe(1)
    count.set(2)
    flush()
    expect(document.body.textContent).toBe('price: 5')
  })

  it('recovers through a chain of derived States', () => {
    const { count, average } = divider()
    const label = compute(() => `avg ${+average}`)
    const upper = compute(() => String(label).toUpperCase())
    SnapseRoot(div(upper).catch('fallback'), 'tail')
    flush()
    count.set(0)
    flush()
    expect(document.body.textContent).toBe('fallbacktail')
    count.set(5)
    flush()
    expect(document.body.textContent).toBe('AVG 2tail')
  })

  it('recovers an element .catch() whose attribute binding was poisoned', () => {
    const { count, average } = divider()
    const cls = compute(() => `w${+average}`)
    SnapseRoot(div(div({ class: cls }, 'content').catch('fallback'), 'tail'))
    flush()
    count.set(0)
    flush()
    expect(document.body.textContent).toBe('fallbacktail')
    count.set(2)
    flush()
    expect(document.body.textContent).toBe('contenttail')
    expect(document.querySelector('.w5')).not.toBeNull()
  })

  it('recovers when a component body coerced the poisoned State itself', () => {
    const { count, average } = divider(0)
    const App = component(() => div(`value ${+average}`))
    SnapseRoot(App().catch('fallback'))
    flush()
    expect(document.body.textContent).toBe('fallback')
    count.set(2)
    flush()
    expect(document.body.textContent).toBe('value 5')
  })

  it('recovers from a rejected promise State once its argument is fixed', async () => {
    const api = state({
      getPrice: async (product: string) => {
        const name = String(product)
        await sleep(0)
        if (name === 'Babelfish') throw new Error(`${name} not found`)
        return name.length
      },
    })
    const s = state({ product: 'Piano' })
    const price = api.getPrice(s.product)
    SnapseRoot(div('price: ', price.or('loading')).catch(e => div(String((e.cause as Error).message))))
    flush()
    await sleep(5)
    flush()
    expect(document.body.textContent).toBe('price: 5')

    s.product.set('Babelfish')
    flush()
    await sleep(5)
    flush()
    expect(document.body.textContent).toBe('Babelfish not found')

    s.product.set('Bicycle')
    flush()
    expect(document.body.textContent).toBe('price: loading')
    await sleep(5)
    flush()
    expect(document.body.textContent).toBe('price: 7')
  })

  it('stops watching once the boundary showing the fallback is removed', () => {
    const { count, average } = divider()
    const show = state(true)
    let builds = 0
    const Inner = component(() => {
      builds++
      return div('price: ', average)
    })
    SnapseRoot(show.opt(Inner().catch('fallback'), 'hidden'))
    flush()
    count.set(0)
    flush()
    expect(document.body.textContent).toBe('fallback')
    show.set(false)
    flush()
    const buildsWhenHidden = builds
    count.set(2)
    expect(() => flush()).not.toThrow()
    expect(document.body.textContent).toBe('hidden')
    expect(builds).toBe(buildsWhenHidden)
  })

  it('leaves the fallback for errors that did not come from a State object', () => {
    const bad = state(true)
    const primitive = compute(() => {
      if (+bad) throw 'plain string'
      return 'ok'
    })
    let captured: RenderError | undefined
    SnapseRoot(div(primitive).catch(e => {
      captured = e
      return 'fallback'
    }))
    flush()
    expect(document.body.textContent).toBe('fallback')
    bad.set(false)
    flush()
    expect(document.body.textContent).toBe('fallback')
    captured!.reset()
    expect(document.body.textContent).toBe('ok')
  })

  it('tolerates a manual reset() before the automatic one', () => {
    const { count, average } = divider()
    let builds = 0
    let captured: RenderError | undefined
    const App = component(() => {
      builds++
      return div('price: ', average)
    })
    SnapseRoot(App().catch(e => {
      captured = e
      return 'fallback'
    }))
    flush()
    count.set(0)
    flush()
    count.set(2)
    captured!.reset()
    expect(document.body.textContent).toBe('price: 5')
    expect(() => flush()).not.toThrow()
    expect(document.body.textContent).toBe('price: 5')
    expect(builds).toBe(2)
  })
})
