import { ESLintUtils, type TSESTree } from '@typescript-eslint/utils'
import type ts from 'typescript'
import { isMistypedAwait, isNullish, isStateType, mayBeNullish, mayBeState } from './stateTypes.ts'

// A State is an object, so it is never `===` to a plain value. Only a value known to be a State is
// reported: one that may also be a plain value, such as a `MaybeState<T>` parameter, compares correctly
// when it is plain. Comparing with another value that may be a State is allowed, as it may check whether
// both are the same State. Comparing with null or undefined is allowed
// only where the State side may itself be null or undefined: a presence check on an optional State.
// `==` converts the State to its value, so it works.

export const noStateStrictEquality = ESLintUtils.RuleCreator.withoutDocs({
  meta: {
    type: 'problem',
    messages: {
      strictEquality: 'A State is never `===` to a value. Compare reactively with `.is(…)`, or compare its '
        + 'value, e.g. `String(x) === "a"` or `+x === 2`.',
    },
    schema: [],
  },
  defaultOptions: [],
  create(context) {
    const services = ESLintUtils.getParserServices(context)
    const checker = services.program.getTypeChecker()
    // An awaited primitive State is its plain value, whatever its type says
    const typeOf = (node: TSESTree.Node) => {
      const type = services.getTypeAtLocation(node)
      return node.type === 'AwaitExpression' && isMistypedAwait(type) ? checker.getAnyType() : type
    }

    // any and unknown may hold a State
    const isUnknown = (type: ts.Type) => checker.isTypeAssignableTo(checker.getStringType(), type)
      && checker.isTypeAssignableTo(checker.getNumberType(), type)
    const isNullishOnly = (type: ts.Type) =>
      (type.isUnion() ? type.types : [type]).every(t => isNullish(checker, t))

    // Whether _type_ is a State in every case, except possibly null or undefined
    const isKnownState = (type: ts.Type) => mayBeState(type)
      && (type.isUnion() ? type.types : [type]).every(t => isStateType(t) || isNullish(checker, t))

    // Whether `===` between _side_ and _other_ can never be true, other than in a presence check
    const isWrong = (side: ts.Type, other: ts.Type) => isKnownState(side) && !mayBeState(other)
      && !isUnknown(other) && !(isNullishOnly(other) && mayBeNullish(checker, side))

    return {
      BinaryExpression(node) {
        if (node.operator !== '===' && node.operator !== '!==') return
        const left = typeOf(node.left)
        const right = typeOf(node.right)
        if (isWrong(left, right)) context.report({ node: node.left, messageId: 'strictEquality' })
        else if (isWrong(right, left)) context.report({ node: node.right, messageId: 'strictEquality' })
      },
      SwitchStatement(node) {
        const discriminant = typeOf(node.discriminant)
        if (node.cases.some(c => c.test && isWrong(discriminant, typeOf(c.test)))) {
          context.report({ node: node.discriminant, messageId: 'strictEquality' })
        }
      },
    }
  },
})
