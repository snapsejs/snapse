import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setupDOM } from './common/dom.js'
import { SnapseRoot, component, compute, flush, peek, state } from '@/index.js'
import { div } from '@/DOM/elements/DOMElements.js'
import { sleep } from '@/common/test/testUtil.js'

describe('promises in DOM', () => {
  beforeEach(() => setupDOM())

  it('renders a promise when it resolves', async () => {
    const promise = new Promise<string | undefined>(resolve => setTimeout(() => resolve('ko'), 1))

    const MyApp = component(() => {
      return div(
        'b',
        promise,
        'e',
      )
    })
    SnapseRoot(MyApp())
    flush()
    expect(document.body.textContent).toBe('be')
    await sleep(2)
    flush()
    expect(document.body.textContent).toBe('bkoe')
  })

  it('renders an async component when it returns', async () => {
    const Async = component(async () => {
      await sleep(1)
      return div('returned')
    })

    const MyApp = component(() => {
      return div(
        'b',
        Async(),
        'e',
      )
    })
    SnapseRoot(MyApp())
    flush()
    expect(document.body.textContent).toBe('be')
    await sleep(2)
    flush()
    expect(document.body.textContent).toBe('breturnede')
  })

  it('renders fallback for an async component until it returns', async () => {
    const Async = component(async () => {
      await sleep(1)
      return div('returned')
    })

    const MyApp = component(() => {
      return div(
        'b',
        Async().or('loading'),
        'e',
      )
    })
    SnapseRoot(MyApp())
    flush()
    expect(document.body.textContent).toBe('bloadinge')
    await sleep(2)
    flush()
    expect(document.body.textContent).toBe('breturnede')
  })

  it('renders a sync component directly, not its .or() fallback', () => {
    // ComponentController.createNode() only takes the async/PromiseTransform path when the
    // component itself is an async function -- a sync component's return value is a plain
    // ChildProp (e.g. a NodeController, string, or array), not a thenable, so routing it through
    // PromiseTransform (which unconditionally calls `promise.then(...)`) would throw. .or()
    // being called doesn't change that: the fallback only ever applies while a *real* async
    // component's promise is still pending.
    const Sync = component(() => div('sync-result'))
    const MyApp = component(() => div('b', Sync().or('fallback'), 'e'))
    SnapseRoot(MyApp())
    expect(() => flush()).not.toThrow()
    expect(document.body.textContent).toBe('bsync-resulte')
  })

  it('preserves ComponentController.or\'s real behavior when called through a State', async () => {
    // A state holding a ComponentController is STATE_DOMOBJECT, whose .or() delegates to the
    // component's own .or() (rather than the generic chain-function fallback) precisely so this
    // still works - proving the delegation doesn't just type-check but actually preserves the
    // real async-placeholder behavior.
    const Async = component(async () => {
      await sleep(1)
      return div('returned')
    })

    const MyApp = component(() => {
      const c = state(Async()).or('loading')
      return div('b', c, 'e')
    })
    SnapseRoot(MyApp())
    flush()
    expect(document.body.textContent).toBe('bloadinge')
    await sleep(2)
    flush()
    expect(document.body.textContent).toBe('breturnede')
  })
})

describe('reactive DOM updates from promise-backed computations', () => {
  beforeEach(() => setupDOM())

  const prices: Record<number, number> = { 1: 10, 2: 20 }
  const rates: Record<string, number> = { EUR: 1, SEK: 11, USD: 2 }

  // Mocked API calls. A call's delay can be set per argument, to make an earlier call settle last. The
  //   key is read before the await, so that a State passed as the key is tracked.
  const mockApi = <K extends PropertyKey>(
    table: Record<K, number>, delays: Partial<Record<K, number>> = {},
  ) =>
    vi.fn(async (key: K): Promise<number> => {
      const name = String(key)
      const value = table[key]
      const delay = delays[key] ?? 1
      await sleep(delay)
      if (value === undefined) throw new Error(`unknown: ${name}`)
      return value
    })

  // Each API call is a function State, called with the State it depends on, so a change to one State
  //   calls only its API again. The DOM shows a synchronous compute that combines the results.
  const setup = (delays: { rate?: Partial<Record<string, number>> } = {}) => {
    const priceApi = mockApi(prices)
    const rateApi = mockApi(rates, delays.rate)
    const getPrice = state(priceApi)
    const getExchangeRate = state(rateApi)
    const s = state({ productId: 1, currency: 'EUR' })
    const price = getPrice(s.productId)
    const rate = getExchangeRate(s.currency)
    const total = compute(() => {
      const p = peek(price)
      const r = peek(rate)
      return p === undefined || r === undefined ? 'loading' : String(p * r)
    })
    const App = component(() => div('total: ', total))
    SnapseRoot(App())
    flush()
    return { s, getPrice: priceApi, getExchangeRate: rateApi }
  }

  // The plain value of the key the mocked API was last called with
  const lastKey = (api: { mock: { lastCall?: unknown[] } }) => peek(api.mock.lastCall![0])

  const settle = async () => {
    await sleep(5)
    flush()
  }

  it('shows the combined result once both calls resolve, calling each API once', async () => {
    const { getPrice, getExchangeRate } = setup()
    expect(document.body.textContent).toBe('total: loading')
    await settle()
    expect(document.body.textContent).toBe('total: 10')
    expect(getPrice).toHaveBeenCalledTimes(1)
    expect(getExchangeRate).toHaveBeenCalledTimes(1)
  })

  it('calls only the exchange rate API again when the currency changes', async () => {
    const { s, getPrice, getExchangeRate } = setup()
    await settle()
    s.currency.set('SEK')
    flush()
    expect(document.body.textContent).toBe('total: loading')
    await settle()
    expect(document.body.textContent).toBe('total: 110')
    expect(getPrice).toHaveBeenCalledTimes(1)
    expect(getExchangeRate).toHaveBeenCalledTimes(2)
    expect(lastKey(getExchangeRate)).toBe('SEK')
  })

  it('calls only the price API again when the product changes', async () => {
    const { s, getPrice, getExchangeRate } = setup()
    await settle()
    s.productId.set(2)
    flush()
    expect(document.body.textContent).toBe('total: loading')
    await settle()
    expect(document.body.textContent).toBe('total: 20')
    expect(getPrice).toHaveBeenCalledTimes(2)
    expect(lastKey(getPrice)).toBe(2)
    expect(getExchangeRate).toHaveBeenCalledTimes(1)
  })

  it('calls each API once more when both States change together', async () => {
    const { s, getPrice, getExchangeRate } = setup()
    await settle()
    s.productId.set(2)
    s.currency.set('USD')
    flush()
    await settle()
    expect(document.body.textContent).toBe('total: 40')
    expect(getPrice).toHaveBeenCalledTimes(2)
    expect(getExchangeRate).toHaveBeenCalledTimes(2)
  })

  it('calls both APIs again when both calls share one compute', async () => {
    // For contrast: both States are read before the first await, so either one changing reruns both calls
    const getPrice = mockApi(prices)
    const getExchangeRate = mockApi(rates)
    const s = state({ productId: 1, currency: 'EUR' })
    const total = compute(async () => {
      const [p, r] = await Promise.all([getPrice(+s.productId), getExchangeRate(String(s.currency))])
      return p * r
    })
    SnapseRoot(component(() => div('total: ', total))())
    flush()
    await settle()
    expect(document.body.textContent).toBe('total: 10')
    s.currency.set('SEK')
    flush()
    await settle()
    expect(document.body.textContent).toBe('total: 110')
    expect(getPrice).toHaveBeenCalledTimes(2)
    expect(getExchangeRate).toHaveBeenCalledTimes(2)
  })

  it('never shows the result of a superseded call that settles last', async () => {
    // The SEK rate is slow, so it settles after the USD rate requested after it
    const { s, getExchangeRate } = setup({ rate: { SEK: 8 } })
    await settle()
    s.currency.set('SEK')
    flush()
    await sleep(1)
    s.currency.set('USD')
    flush()
    await settle()
    expect(document.body.textContent).toBe('total: 20')
    await sleep(8)
    flush()
    expect(document.body.textContent).toBe('total: 20')
    expect(getExchangeRate).toHaveBeenCalledTimes(3)
  })

  it('shows a rejected call through .catch()', async () => {
    const getExchangeRate = state(mockApi(rates))
    const s = state({ currency: 'EUR' })
    const rate = getExchangeRate(s.currency)
    const Fallback = component(({ renderError }) => div('error: ', (renderError!.cause as Error).message))
    const App = component(() => div('rate: ', rate))
    SnapseRoot(App().catch(Fallback()))
    flush()
    await settle()
    expect(document.body.textContent).toBe('rate: 1')
    s.currency.set('XXX')
    flush()
    await settle()
    expect(document.body.textContent).toBe('error: unknown: XXX')
  })
})
