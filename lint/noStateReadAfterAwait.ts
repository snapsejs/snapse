import { ESLintUtils, type TSESTree } from '@typescript-eslint/utils'
import type ts from 'typescript'
import { childNodes } from './astUtils.ts'
import { isStateType } from './stateTypes.ts'

// Only the State reads an async computation makes before its first `await` are tracked: a read after
// it never becomes a dependency, so changes to that State silently leave the result stale. Moving the
// read before the `await` would make every change rerun the awaited call too. The fix is to split the
// computation: one async compute for the awaited value, and a separate compute that combines it with
// the State. Every async function is checked, since a reactive one cannot always be told apart.
//
// Components are exempt: a component body is never tracked and never reruns, so a value it reads is a
// snapshot with or without an `await`. Its reactivity comes from the States it returns, which keep
// working after an `await`.

type FunctionNode = TSESTree.ArrowFunctionExpression | TSESTree.FunctionDeclaration
  | TSESTree.FunctionExpression

const isFunction = (node: TSESTree.Node): node is FunctionNode => node.type === 'ArrowFunctionExpression'
  || node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression'

// Whether _fn_ is a component body, passed directly to `component(…)`
const isComponentBody = (fn: TSESTree.Node) => fn.parent?.type === 'CallExpression'
  && fn.parent.callee.type === 'Identifier' && fn.parent.callee.name === 'component'
  && fn.parent.arguments.includes(fn as TSESTree.CallExpressionArgument)

const isLoop = (node: TSESTree.Node) => node.type === 'ForStatement' || node.type === 'ForInStatement'
  || node.type === 'ForOfStatement' || node.type === 'WhileStatement' || node.type === 'DoWhileStatement'

// Whether _child_ of _loop_ runs again on each iteration: everything but a for statement's init and a
// for-of or for-in statement's iterated expression
const repeats = (loop: TSESTree.Node, child: TSESTree.Node) =>
  !(loop.type === 'ForStatement' && loop.init === child)
  && !((loop.type === 'ForOfStatement' || loop.type === 'ForInStatement') && loop.right === child)

// Calls that convert their argument to its plain value, though their parameters accept anything
const CONVERTING_FUNCTIONS = new Set(['peek', 'String', 'Number', 'Boolean', 'BigInt'])

type AwaitInfo = { firstEnd: number | undefined, loops: Set<TSESTree.Node> }

export const noStateReadAfterAwait = ESLintUtils.RuleCreator.withoutDocs({
  meta: {
    type: 'problem',
    messages: {
      readAfterAwait: 'This State is read after `await`, so it is not tracked: changes to it will not '
        + 'update the result. Split the computation: compute the awaited value in its own async compute, '
        + 'and use it with this State in a separate compute, e.g. '
        + '`const base = compute(async () => await load())` and `compute(() => base * s.factor)`.',
    },
    schema: [],
  },
  defaultOptions: [],
  create(context) {
    const services = ESLintUtils.getParserServices(context)
    const checker = services.program.getTypeChecker()
    const typeOf = (node: TSESTree.Node) => services.getTypeAtLocation(node)

    // Where _fn_'s first await ends, and the loops in it that contain an await. Awaits in nested
    //   functions belong to those functions.
    const awaitInfo = new Map<FunctionNode, AwaitInfo>()
    const analyze = (fn: FunctionNode): AwaitInfo => {
      let info = awaitInfo.get(fn)
      if (info) return info
      info = { firstEnd: undefined, loops: new Set() }
      const found = info
      const addAwait = (node: TSESTree.Node, end: number) => {
        if (found.firstEnd === undefined || end < found.firstEnd) found.firstEnd = end
        for (let n = node.parent; n && n !== fn; n = n.parent) if (isLoop(n)) found.loops.add(n)
      }
      const visit = (node: TSESTree.Node) => {
        if (node.type === 'AwaitExpression') addAwait(node, node.range[1])
        // The body of a for await loop runs after the iteration's await
        if (node.type === 'ForOfStatement' && node.await) {
          addAwait(node.body, node.right.range[1])
          found.loops.add(node)
        }
        for (const child of childNodes(node)) if (!isFunction(child)) visit(child)
      }
      visit(fn.body)
      awaitInfo.set(fn, info)
      return info
    }

    const isAfterAwait = (node: TSESTree.Node) => {
      let fn: TSESTree.Node | undefined = node.parent
      while (fn && !(isFunction(fn) && fn.async)) fn = fn.parent
      if (!fn || isComponentBody(fn)) return false
      const { firstEnd, loops } = analyze(fn as FunctionNode)
      if (firstEnd === undefined) return false
      if (node.range[0] >= firstEnd) return true
      for (let child: TSESTree.Node = node, n = node.parent; n && n !== fn; child = n, n = n.parent) {
        if (loops.has(n) && repeats(n, child)) return true
      }
      return false
    }

    // A target type that cannot hold a State, and is narrower than any or unknown
    const isPlainTarget = (type: ts.Type) =>
      !(checker.isTypeAssignableTo(checker.getStringType(), type)
        && checker.isTypeAssignableTo(checker.getNumberType(), type))
      && !(type.isUnion() ? type.types : [type]).some(isStateType)

    // Whether the parent of _node_, a State, uses its value
    const usesValue = (node: TSESTree.Node): boolean => {
      const parent = node.parent!
      switch (parent.type) {
        case 'BinaryExpression':
        case 'LogicalExpression':
        case 'TemplateLiteral':
          return true
        case 'UnaryExpression':
          return parent.operator !== 'typeof' && parent.operator !== 'void'
        case 'IfStatement':
        case 'WhileStatement':
        case 'DoWhileStatement':
        case 'ForStatement':
        case 'ConditionalExpression':
          return parent.test === node
        case 'MemberExpression': {
          if (parent.computed && parent.property === node) return true
          if (parent.object !== node) return false
          const name = !parent.computed && parent.property.type === 'Identifier' ? parent.property.name : ''
          if (name === 'set') return false
          // A method returning a chained State, such as `.not()`, does not read the value
          const call = parent.parent
          const result = call?.type === 'CallExpression' && call.callee === parent ? call : parent
          return !isStateType(typeOf(result))
        }
        case 'CallExpression': {
          if (parent.callee === node || !parent.arguments.includes(node as TSESTree.CallExpressionArgument)) {
            return false
          }
          if (parent.callee.type === 'Identifier' && CONVERTING_FUNCTIONS.has(parent.callee.name)) return true
          const tsNode = services.esTreeNodeToTSNodeMap.get(node) as ts.Expression
          const contextual = checker.getContextualType(tsNode)
          return !!contextual && isPlainTarget(contextual)
        }
        default:
          return false
      }
    }

    // The position checks come first: unlike the type, they need no type checking
    const check = (node: TSESTree.Node) => {
      if (!isAfterAwait(node) || !usesValue(node) || !isStateType(typeOf(node))) return
      context.report({ node, messageId: 'readAfterAwait' })
    }

    return { MemberExpression: check, Identifier: check }
  },
})
