import type { ParserServicesWithTypeInformation, TSESTree } from '@typescript-eslint/utils'
import type ts from 'typescript'
import { isStateType } from './stateTypes.ts'

// Calls that convert their argument to its plain value, though their parameters accept anything
const CONVERTING_FUNCTIONS = new Set(['peek', 'String', 'Number', 'Boolean', 'BigInt'])

// Checks that need the types of the program being linted
export const valueUse = (services: ParserServicesWithTypeInformation) => {
  const checker = services.program.getTypeChecker()
  const typeOf = (node: TSESTree.Node) => services.getTypeAtLocation(node)

  // A target type that cannot hold a State, and is narrower than any or unknown
  const isPlainTarget = (type: ts.Type) =>
    !(checker.isTypeAssignableTo(checker.getStringType(), type)
      && checker.isTypeAssignableTo(checker.getNumberType(), type))
    && !(type.isUnion() ? type.types : [type]).some(isStateType)

  // Whether the parent of _node_, a State, uses its value rather than the State itself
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

  // Whether _call_ creates a chained State that updates with its arguments: a call of a function State,
  //   or of a State's method, such as `.is()`, that returns a State
  const isReactiveCall = (call: TSESTree.CallExpression) => {
    const callee = call.callee
    const target = callee.type === 'MemberExpression' ? callee.object : callee
    return isStateType(typeOf(target)) && isStateType(typeOf(call))
  }

  return { usesValue, isReactiveCall }
}
