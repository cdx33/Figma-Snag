/** Minimal parent chain, satisfied by Figma nodes and by test mocks. */
export interface TreeNode {
  id: string;
  name: string;
  type: string;
  parent: TreeNode | null;
}

const CONTAINERS_OF_SCREENS = new Set(['PAGE', 'SECTION', 'DOCUMENT']);

/**
 * The screen a node belongs to: the outermost ancestor (or the node itself) that sits
 * directly on the page or inside a section. Returns null for pages and sections.
 */
export function findScreen<T extends TreeNode>(node: T): T | null {
  if (CONTAINERS_OF_SCREENS.has(node.type)) return null;
  let cur: TreeNode = node;
  while (cur.parent && !CONTAINERS_OF_SCREENS.has(cur.parent.type)) cur = cur.parent;
  return cur as T;
}

export const PATH_SEPARATOR = ' › ';

/** Layer names from the screen down to the node. */
export function pathFrom(screen: TreeNode, node: TreeNode): string {
  const names: string[] = [];
  let cur: TreeNode | null = node;
  while (cur) {
    names.unshift(cur.name);
    if (cur.id === screen.id) break;
    cur = cur.parent;
  }
  return names.join(PATH_SEPARATOR);
}
