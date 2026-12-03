// The scene tree the bridge sends (bridge/stellar_bridge.gd, _tree) as text for an agent (godot_tree).

const TREE_LINES = 400;

/** The tree from the bridge as indented lines: name (type) "text" [x,y w×h] and what else it says. */
export function treeLines(node, depth = 0, out = []) {
  if (out.length >= TREE_LINES) return out;
  const bits = [`${'  '.repeat(depth)}${node.name} (${node.type})`];
  if (node.text) bits.push(JSON.stringify(node.text));
  if (node.placeholder_text) bits.push(`placeholder ${JSON.stringify(node.placeholder_text)}`);
  if (node.rect) bits.push(`[${node.rect[0]},${node.rect[1]} ${node.rect[2]}×${node.rect[3]}]`);
  if (node.at) bits.push(`at ${node.at[0]},${node.at[1]}`);
  if (node.position) bits.push(`pos ${node.position.join(', ')}`);
  if (node.script) bits.push(node.script);
  for (const flag of ['hidden', 'offscreen', 'disabled', 'truncated']) if (node[flag]) bits.push(flag);
  out.push(bits.join(' '));
  for (const child of node.children || []) treeLines(child, depth + 1, out);
  return out;
}
