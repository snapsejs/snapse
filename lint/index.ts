import { noAsyncStateReturn } from './noAsyncStateReturn.ts'
import { noBooleanStateArgument } from './noBooleanStateArgument.ts'
import { noStateReadAfterAwait } from './noStateReadAfterAwait.ts'
import { noStateTruthiness } from './noStateTruthiness.ts'
import { noStateValueArgument } from './noStateValueArgument.ts'
import { noUntypedAwaitedState } from './noUntypedAwaitedState.ts'

export default {
  rules: {
    'no-async-state-return': noAsyncStateReturn,
    'no-boolean-state-argument': noBooleanStateArgument,
    'no-state-read-after-await': noStateReadAfterAwait,
    'no-state-truthiness': noStateTruthiness,
    'no-state-value-argument': noStateValueArgument,
    'no-untyped-awaited-state': noUntypedAwaitedState,
  },
}
