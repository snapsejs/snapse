import type { TSESTree } from '@typescript-eslint/utils'

export function childNodes(node: TSESTree.Node): TSESTree.Node[] {
  const children: TSESTree.Node[] = []
  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent') continue
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item && typeof item === 'object' && typeof (item as TSESTree.Node).type === 'string') {
        children.push(item as TSESTree.Node)
      }
    }
  }
  return children
}
