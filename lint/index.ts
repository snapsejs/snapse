import { noAsyncStateReturn } from './noAsyncStateReturn.ts'
import { noBooleanStateArgument } from './noBooleanStateArgument.ts'
import { noStateTruthiness } from './noStateTruthiness.ts'
import { noUntypedAwaitedState } from './noUntypedAwaitedState.ts'

export default {
  rules: {
    'no-async-state-return': noAsyncStateReturn,
    'no-boolean-state-argument': noBooleanStateArgument,
    'no-state-truthiness': noStateTruthiness,
    'no-untyped-awaited-state': noUntypedAwaitedState,
  },
}
