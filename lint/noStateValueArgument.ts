import { ESLintUtils, type TSESTree } from '@typescript-eslint/utils'
import { childNodes } from './astUtils.ts'
import { isStateType } from './stateTypes.ts'
import { valueUse } from './valueUse.ts'

// A call of a function State, or of a State's method such as `.is()`, creates a chained State that updates
// when its State arguments change. An argument that is the current value of a State, such as
// `getPrice(+s.productId)`, is computed once, outside the chained State, so the result never updates.
// `peek()` marks an intended snapshot. Inside a computation the value is tracked by the computation
// itself: a function passed to `compute()`, written in a `state()` argument, or passed to a reactive call.

type FunctionNode = TSESTree.ArrowFunctionExpression | TSESTree.FunctionDeclaration
  | TSESTree.FunctionExpression

const isFunction = (node: TSESTree.Node): node is FunctionNode => node.type === 'ArrowFunctionExpression'
  || node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression'

// Not a type guard: a false result says nothing about _node_ being some other call
const isCallTo = (node: TSESTree.Node | undefined, name: string): boolean =>
  node?.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === name

export const noStateValueArgument = ESLintUtils.RuleCreator.withoutDocs({
  meta: {
    type: 'problem',
    messages: {
      valueArgument: '`{{callee}}(…)` receives the current value of a State, so it will not update when '
        + 'the State changes. Pass the State itself, or a computed State such as `compute(() => s.x + 1)`; '
        + 'the function must then convert its parameter itself, e.g. `+id`. Use `peek()` for an intended '
        + 'snapshot.',
    },
    schema: [],
  },
  defaultOptions: [],
  create(context) {
    const services = ESLintUtils.getParserServices(context)
    const typeOf = (node: TSESTree.Node) => services.getTypeAtLocation(node)
    const { usesValue, isReactiveCall } = valueUse(services)

    // Whether _node_ runs inside a computation, which tracks the States it reads
    const isTracked = (node: TSESTree.Node) => {
      for (let n = node.parent; n; n = n.parent) {
        if (!isFunction(n)) continue
        const parent = n.parent
        if (isCallTo(parent, 'compute')) return true
        if (parent?.type === 'CallExpression' && parent.callee !== n && isReactiveCall(parent)) return true
        // A function written in a state() argument, directly or inside object and array literals
        let literal: TSESTree.Node | undefined = parent
        while (literal?.type === 'Property' || literal?.type === 'ObjectExpression'
          || literal?.type === 'ArrayExpression') literal = literal.parent
        if (isCallTo(literal, 'state')) return true
      }
      return false
    }

    // Whether _node_ reads the value of a State, other than through peek()
    const readsValue = (node: TSESTree.Node): boolean => {
      if (isFunction(node) || isCallTo(node, 'peek')) return false
      if ((node.type === 'Identifier' || node.type === 'MemberExpression')
        && usesValue(node) && isStateType(typeOf(node))) return true
      return childNodes(node).some(readsValue)
    }

    return {
      CallExpression(node) {
        if (!node.arguments.length || !isReactiveCall(node) || isTracked(node)) return
        for (const argument of node.arguments) {
          if (argument.type === 'SpreadElement' || isStateType(typeOf(argument))) continue
          if (!readsValue(argument)) continue
          const callee = context.sourceCode.getText(node.callee)
          context.report({ node: argument, messageId: 'valueArgument', data: { callee } })
        }
      },
    }
  },
})
