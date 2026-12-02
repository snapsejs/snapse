import type { LightState } from './LightState.js'

const poisonCauses = new WeakMap<object, unknown>()
// The first state found holding each (object) cause: the state whose own function threw it, or whose
//   promise rejected with it. States that merely rethrow it while reading a poisoned source come later.
const poisonOrigins = new WeakMap<object, LightState>()

export const createPoisonedValue = (cause: unknown): unknown => {
  const marker: object = new Proxy(Object.create(null), {
    getPrototypeOf: () => null,
    get(_target, prop) {
      if (prop === Symbol.toPrimitive) return () => {
        throw cause
      }
      throw cause
    },
    has: () => {
      throw cause
    },
  })
  poisonCauses.set(marker, cause)
  return marker
}

export const isPoisoned = (v: unknown): v is object => poisonCauses.has(v as object)

export const throwIfPoisoned = (v: unknown) => {
  const cause = poisonCauses.get(v as object)
  if (cause) throw cause
}

export const getPoisonCause = (v: object): unknown => poisonCauses.get(v)

// Records _ls_ as the origin of _marker_'s cause, unless an earlier origin still holds that cause
export const notePoisonOrigin = (ls: LightState, marker: unknown) => {
  const cause = poisonCauses.get(marker as object)
  if (!(cause instanceof Object)) return
  const origin = poisonOrigins.get(cause)
  if (!origin || poisonCauses.get(origin.v as object) !== cause) poisonOrigins.set(cause, ls)
}

export const getPoisonOrigin = (cause: unknown): LightState | undefined => poisonOrigins.get(cause as object)
