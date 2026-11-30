import { Transform } from './Transform.js'
import { transforms } from './transforms.js'
import { LightState } from '@/state/stateInternals/LightState.js'
import { updateValue } from '../stateInternals/stateUpdate.js'

export class PromiseTransform<T = unknown> extends Transform {
  constructor(promise: Promise<T>) {
    super()
    this.tgt = new LightState<T | undefined>(undefined)
    updateValue(this.tgt, promise as T)
  }

  override execute() {
    return this.tgt
  }
}

transforms.PromiseTransform = PromiseTransform
