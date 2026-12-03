/**
 * Convert a Jira comment body (Atlassian Document Format) to plain text
 * for the detector. Code blocks and quotes are skipped on purpose: a quoted
 * "I'll look into it" is someone else's promise, not a new one.
 */
const BLOCK_NODES = new Set(['paragraph', 'heading', 'listItem', 'tableRow', 'panel', 'rule']);
const SKIP_NODES = new Set(['codeBlock', 'blockquote', 'mediaSingle', 'mediaGroup', 'media']);

export function adfToText(body) {
  if (body == null) return '';
  if (typeof body === 'string') return body; // some APIs return plain/wiki text
  const out = [];

  const walk = (node) => {
    if (!node || SKIP_NODES.has(node.type)) return;
    switch (node.type) {
      case 'text':
        out.push(node.text || '');
        return;
      case 'hardBreak':
        out.push('\n');
        return;
      case 'mention':
        out.push(node.attrs?.text || '@someone');
        return;
      case 'emoji':
        out.push(node.attrs?.text || '');
        return;
      case 'inlineCard':
        out.push(node.attrs?.url || '');
        return;
      default:
        break;
    }
    (node.content || []).forEach(walk);
    if (BLOCK_NODES.has(node.type)) out.push('\n');
  };

  walk(body);
  return out.join('').replace(/\n{3,}/g, '\n\n').trim();
}
