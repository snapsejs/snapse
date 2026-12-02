import { ASTUtils, ESLintUtils, type TSESLint, type TSESTree } from '@typescript-eslint/utils'
import { childNodes } from './astUtils.ts'
import { isStateType } from './stateTypes.ts'
import { valueUse } from './valueUse.ts'

// Only the State reads an async computation makes before its first `await` are tracked: a read after
// it never becomes a dependency, so changes to that State silently leave the result stale. Moving the
// read before the `await` would make every change rerun the awaited call too. The fix is to split the
// computation: one async compute for the awaited value, and a separate compute that combines it with
// the State. Every async function is checked, since a reactive one cannot always be told apart.
//
// A State whose value is read before the first `await` is a dependency already, so reading it again
// after the `await` is fine. That earlier read only counts if it surely runs: not in a branch, a
// short-circuited operand, a loop body, a `try` or a nested function.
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

// Whether _child_ of _parent_ may be skipped when _parent_ itself runs, or run only later
const isConditional = (parent: TSESTree.Node, child: TSESTree.Node): boolean => {
  switch (parent.type) {
    case 'IfStatement':
    case 'ConditionalExpression':
    case 'WhileStatement':
      return child !== parent.test
    case 'ForStatement':
      return child !== parent.init && child !== parent.test
    case 'ForOfStatement':
    case 'ForInStatement':
      return child !== parent.right
    case 'SwitchStatement':
      return child !== parent.discriminant
    case 'LogicalExpression':
    case 'AssignmentPattern':
      return child === parent.right
    case 'AssignmentExpression':
      return child === parent.right && /^(\|\||&&|\?\?)=$/.test(parent.operator)
    case 'DoWhileStatement':
    case 'TryStatement':
    case 'LabeledStatement':
    case 'ChainExpression':
    case 'ClassBody':
      return true
    default:
      return isFunction(parent)
  }
}

type AwaitInfo = {
  firstEnd: number | undefined
  loops: Set<TSESTree.Node>
  // The States whose value is surely read before the first await, by stateKey
  tracked?: Set<string>
}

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

    // The async function in which _node_ may run after an await, if any
    const isAfterAwait = (node: TSESTree.Node): FunctionNode | undefined => {
      let fn: TSESTree.Node | undefined = node.parent
      while (fn && !(isFunction(fn) && fn.async)) fn = fn.parent
      if (!fn || isComponentBody(fn)) return undefined
      const asyncFn = fn as FunctionNode
      const { firstEnd, loops } = analyze(asyncFn)
      if (firstEnd === undefined) return undefined
      if (node.range[0] >= firstEnd) return asyncFn
      for (let child: TSESTree.Node = node, n = node.parent; n && n !== fn; child = n, n = n.parent) {
        if (loops.has(n) && repeats(n, child)) return asyncFn
      }
      return undefined
    }

    const { usesValue } = valueUse(services)

    // Identifies the State that _node_ names: its root variable, if never reassigned, and the names
    //   of the members it reaches through. Undefined for anything else, such as a computed member.
    const variableIds = new Map<TSESLint.Scope.Variable, number>()
    const stateKey = (node: TSESTree.Node): string | undefined => {
      if (node.type === 'MemberExpression') {
        if (node.computed) return undefined
        const objectKey = stateKey(node.object)
        return objectKey && `${objectKey}.${node.property.name}`
      }
      if (node.type !== 'Identifier') return undefined
      const variable = ASTUtils.findVariable(context.sourceCode.getScope(node), node)
      if (!variable || variable.references.some(r => r.isWrite() && !r.init)) return undefined
      let id = variableIds.get(variable)
      if (id === undefined) variableIds.set(variable, id = variableIds.size)
      return String(id)
    }

    // Whether _node_ runs, whenever _fn_ does, before _fn_'s first await
    const surelyRunsFirst = (node: TSESTree.Node, fn: FunctionNode) => {
      for (let child = node, n: TSESTree.Node = node.parent!; n !== fn; child = n, n = n.parent!) {
        if (isConditional(n, child)) return false
      }
      return true
    }

    // Whether the State _node_ names had its value read before _fn_'s first await
    const isTracked = (node: TSESTree.Node, fn: FunctionNode, info: AwaitInfo) => {
      const key = stateKey(node)
      if (key === undefined) return false
      if (!info.tracked) {
        const tracked = info.tracked = new Set()
        const visit = (n: TSESTree.Node) => {
          if (n.range[0] >= info.firstEnd!) return
          if ((n.type === 'Identifier' || n.type === 'MemberExpression') && n.range[1] <= info.firstEnd!
            && surelyRunsFirst(n, fn)) {
            const k = stateKey(n)
            // Only a key a later read shares can be a State, so its type need not be checked
            if (k !== undefined && usesValue(n)) tracked.add(k)
          }
          for (const child of childNodes(n)) if (!isFunction(child)) visit(child)
        }
        visit(fn.body)
      }
      return info.tracked.has(key)
    }

    // The position checks come first: unlike the type, they need no type checking
    const check = (node: TSESTree.Node) => {
      const fn = isAfterAwait(node)
      if (!fn || !usesValue(node) || !isStateType(typeOf(node))) return
      if (isTracked(node, fn, analyze(fn))) return
      context.report({ node, messageId: 'readAfterAwait' })
    }

    return { MemberExpression: check, Identifier: check }
  },
})
