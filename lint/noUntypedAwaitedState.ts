import { ESLintUtils, type TSESTree } from '@typescript-eslint/utils'
import type ts from 'typescript'
import { isMistypedAwait, isStateType } from './stateTypes.ts'

// `await s.x` on a primitive State gives the plain value, but TypeScript types it as the State. Used
// as a State, the value fails: its State methods do not exist, and where a State would keep a DOM
// node or computation updated, the plain value is a snapshot. Converting uses (operators, template
// literals, conditions) and targets with an explicit plain type are fine.

// Whether the parent of _node_ keeps its value, rather than converting it
const keepsValue = (node: TSESTree.Node): boolean => {
  const parent = node.parent!
  switch (parent.type) {
    case 'VariableDeclarator': return parent.init === node
    case 'AssignmentExpression': return parent.right === node
    case 'AssignmentPattern': return parent.right === node
    case 'PropertyDefinition': return parent.value === node
    case 'Property': return parent.value === node
    case 'ArrowFunctionExpression': return parent.body === node
    case 'CallExpression':
    case 'NewExpression': return parent.callee !== node
    case 'ReturnStatement':
    case 'ArrayExpression':
    case 'SpreadElement':
    case 'YieldExpression': return true
    default: return false
  }
}

export const noUntypedAwaitedState = ESLintUtils.RuleCreator.withoutDocs({
  meta: {
    type: 'problem',
    messages: {
      untyped: 'Awaiting a primitive State gives its plain value, but it is typed as the State. '
        + 'Give it a plain type, e.g. `const v: number = await s.x`.',
    },
    schema: [],
  },
  defaultOptions: [],
  create(context) {
    const services = ESLintUtils.getParserServices(context)
    const checker = services.program.getTypeChecker()
    const plainTypes = [checker.getNumberType(), checker.getStringType(), checker.getBooleanType()]

    // A target type that cannot hold a State, and is narrower than any or unknown
    const isPlainTarget = (type: ts.Type) =>
      !(checker.isTypeAssignableTo(checker.getStringType(), type)
        && checker.isTypeAssignableTo(checker.getNumberType(), type))
      && !(type.isUnion() ? type.types : [type]).some(isStateType)

    // Whether the plain value of every State in _type_ has the property _name_
    const plainValueHas = (type: ts.Type, name: string) =>
      (type.isUnion() ? type.types : [type]).filter(isStateType).every(t => {
        const plain = plainTypes.find(p => checker.isTypeAssignableTo(t, p))
        return !!plain && !!checker.getPropertyOfType(checker.getApparentType(plain), name)
      })

    return {
      AwaitExpression(node) {
        const type = services.getTypeAtLocation(node)
        if (!isMistypedAwait(type)) return
        const parent = node.parent
        if (parent.type === 'MemberExpression' && parent.object === node) {
          const name = !parent.computed && parent.property.type === 'Identifier' ? parent.property.name : ''
          if (!plainValueHas(type, name)) context.report({ node, messageId: 'untyped' })
          return
        }
        if (!keepsValue(node)) return
        const tsNode = services.esTreeNodeToTSNodeMap.get(node) as ts.Expression
        const contextual = checker.getContextualType(tsNode)
        if (contextual && isPlainTarget(contextual)) return
        context.report({ node, messageId: 'untyped' })
      },
    }
  },
})
