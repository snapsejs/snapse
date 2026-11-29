import { ASTUtils, ESLintUtils, type TSESLint, type TSESTree } from '@typescript-eslint/utils'
import { isStateType, isThenableState } from './stateTypes.ts'

// An async function that returns a State resolves its promise with it, and a promise resolved with a
// thenable adopts it: a primitive, array or function State's `then` waits for its next update. So
// `await f()` stalls until the State changes, and then gives its new plain value. A type assertion
// does not change the returned value, so the State is looked for through one.
//
// The same holds for `Promise.resolve(state)`, and for a promise's `then` or `catch` callback that
// returns a State. A `finally` callback's result is ignored, and so is that of a callback passed to
// a State's own `then`. Calls to a `resolve` function are checked too: the executor parameter of
// `new Promise(resolve => …)`, and the `resolve` of `Promise.withResolvers()`.

type FunctionNode = TSESTree.ArrowFunctionExpression | TSESTree.FunctionDeclaration
  | TSESTree.FunctionExpression

const isFunction = (node: TSESTree.Node): node is FunctionNode => node.type === 'ArrowFunctionExpression'
  || node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression'

const withoutAssertions = (node: TSESTree.Expression): TSESTree.Expression =>
  node.type === 'TSAsExpression' || node.type === 'TSSatisfiesExpression'
  || node.type === 'TSNonNullExpression' || node.type === 'TSTypeAssertion'
    ? withoutAssertions(node.expression)
    : node

// Whether _node_ is `Promise.<name>`
const isPromiseMember = (node: TSESTree.Node, name: string) => node.type === 'MemberExpression'
  && !node.computed && node.object.type === 'Identifier' && node.object.name === 'Promise'
  && node.property.type === 'Identifier' && node.property.name === name

const isWithResolversCall = (node: TSESTree.Node | null | undefined) =>
  node?.type === 'CallExpression' && isPromiseMember(node.callee, 'withResolvers')

const methodName = (call: TSESTree.CallExpression) => {
  const callee = call.callee
  if (callee.type !== 'MemberExpression' || callee.computed || callee.property.type !== 'Identifier') return
  return callee.property.name
}

export const noAsyncStateReturn = ESLintUtils.RuleCreator.withoutDocs({
  meta: {
    type: 'problem',
    messages: {
      stateReturned: 'An async function returning a State waits for its next update. Return its value, '
        + 'coerced to a primitive, e.g. `+s.count`, `String(s.name)` or `!!+s.flag`.',
      stateResolved: 'A promise resolved with a State waits for its next update. Resolve it with its '
        + 'value, coerced to a primitive, e.g. `+s.count`, `String(s.name)` or `!!+s.flag`.',
    },
    schema: [],
  },
  defaultOptions: [],
  create(context) {
    const services = ESLintUtils.getParserServices(context)

    const check = (returned: TSESTree.Expression, messageId: 'stateReturned' | 'stateResolved') => {
      const value = withoutAssertions(returned)
      // An awaited State is its plain value, though TypeScript may still type it as the State
      if (value.type === 'AwaitExpression') return
      if (isThenableState(services.getTypeAtLocation(value))) context.report({ node: returned, messageId })
    }

    // Whether _fn_ is a promise's `then` or `catch` callback, whose result resolves the next promise
    const isPromiseCallback = (fn: FunctionNode) => {
      const call = fn.parent
      if (fn.type === 'FunctionDeclaration' || call?.type !== 'CallExpression'
        || call.callee.type !== 'MemberExpression') return false
      const index = call.arguments.indexOf(fn)
      const name = methodName(call)
      return (name === 'then' ? index === 0 || index === 1 : name === 'catch' && index === 0)
        && !isStateType(services.getTypeAtLocation(call.callee.object))
    }

    // Checks the first argument of each call to _variable_, a promise's resolve function
    const checkResolveCalls = (variable: TSESLint.Scope.Variable | undefined) => {
      for (const { identifier } of variable?.references ?? []) {
        const call = identifier.parent
        const argument = call?.type === 'CallExpression' && call.callee === identifier && call.arguments[0]
        if (argument && argument.type !== 'SpreadElement') check(argument, 'stateResolved')
      }
    }

    // The message for a function's result, if that result resolves a promise
    const resultMessage = (fn: FunctionNode) =>
      fn.async ? 'stateReturned' : isPromiseCallback(fn) ? 'stateResolved' : undefined

    return {
      ReturnStatement(node) {
        if (!node.argument) return
        let fn: TSESTree.Node | undefined = node.parent
        while (fn && !isFunction(fn)) fn = fn.parent
        const messageId = fn && resultMessage(fn)
        if (messageId) check(node.argument, messageId)
      },
      ArrowFunctionExpression(node) {
        const messageId = node.body.type !== 'BlockStatement' && resultMessage(node)
        if (messageId) check(node.body as TSESTree.Expression, messageId)
      },
      CallExpression(node) {
        const callee = node.callee
        const argument = node.arguments[0]
        if (!argument || argument.type === 'SpreadElement' || callee.type !== 'MemberExpression') return
        if (isPromiseMember(callee, 'resolve')) {
          check(argument, 'stateResolved')
        } else if (methodName(node) === 'resolve' && callee.object.type === 'Identifier') {
          // `r.resolve(…)`, where `r = Promise.withResolvers()`
          const scope = context.sourceCode.getScope(node)
          const definition = ASTUtils.findVariable(scope, callee.object)?.defs[0]?.node
          if (definition?.type === 'VariableDeclarator' && definition.id.type === 'Identifier'
            && isWithResolversCall(definition.init)) {
            check(argument, 'stateResolved')
          }
        }
      },
      NewExpression(node) {
        const executor = node.arguments[0]
        if (node.callee.type !== 'Identifier' || node.callee.name !== 'Promise' || !executor
          || (executor.type !== 'ArrowFunctionExpression' && executor.type !== 'FunctionExpression')) return
        const resolve = executor.params[0]
        if (resolve?.type !== 'Identifier') return
        const variables = context.sourceCode.getDeclaredVariables(executor)
        checkResolveCalls(variables.find(v => v.name === resolve.name))
      },
      // `const { resolve } = Promise.withResolvers()`
      VariableDeclarator(node) {
        if (node.id.type !== 'ObjectPattern' || !isWithResolversCall(node.init)) return
        for (const property of node.id.properties) {
          if (property.type !== 'Property' || property.computed || property.key.type !== 'Identifier'
            || property.key.name !== 'resolve' || property.value.type !== 'Identifier') continue
          const name = property.value.name
          checkResolveCalls(context.sourceCode.getDeclaredVariables(node).find(v => v.name === name))
        }
      },
    }
  },
})
