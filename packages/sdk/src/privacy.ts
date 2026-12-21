import {
  isSensitiveFieldName,
  redactText,
  sanitizeUrlForTelemetry,
} from '@bugsnap/shared';

export interface SanitizedDomNode {
  tag: string;
  attrs?: Record<string, string>;
  text?: string;
  masked?: boolean;
  children?: SanitizedDomNode[];
}

const SKIP_TAGS = new Set(['script', 'noscript', 'style', 'iframe', 'object', 'embed', 'svg']);
const ALLOWED_ATTRS = new Set([
  'id',
  'class',
  'role',
  'type',
  'name',
  'placeholder',
  'aria-label',
  'data-testid',
  'data-bugsnap-mask',
  'href',
  'disabled',
]);

const SENSITIVE_INPUT_TYPES = new Set(['password', 'email', 'tel', 'hidden', 'number']);
const SENSITIVE_AUTOCOMPLETE_PREFIXES = ['cc-', 'current-password', 'new-password', 'one-time-code'];

export function shouldMaskElement(el: Element): boolean {
  if (el.hasAttribute('data-bugsnap-mask') || el.hasAttribute('data-private') || el.hasAttribute('data-sensitive')) {
    return true;
  }
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    const type = (el.getAttribute('type') ?? '').toLowerCase();
    if (SENSITIVE_INPUT_TYPES.has(type)) return true;
    const autocomplete = (el.getAttribute('autocomplete') ?? '').toLowerCase();
    if (SENSITIVE_AUTOCOMPLETE_PREFIXES.some((p) => autocomplete.startsWith(p))) return true;
    const name = el.getAttribute('name') ?? '';
    const id = el.getAttribute('id') ?? '';
    const label = el.getAttribute('aria-label') ?? '';
    if (isSensitiveFieldName(name) || isSensitiveFieldName(id) || isSensitiveFieldName(label)) {
      return true;
    }
  }
  return false;
}

export function getElementSelector(el: Element): string {
  const parts: string[] = [];
  let current: Element | null = el;
  let depth = 0;
  while (current && depth < 5) {
    const tag = current.tagName.toLowerCase();
    if (current.id && /^[A-Za-z0-9_-]{1,40}$/.test(current.id)) {
      parts.unshift(`${tag}#${current.id}`);
      break;
    }
    const testId = current.getAttribute('data-testid');
    if (testId && /^[A-Za-z0-9_-]{1,40}$/.test(testId)) {
      parts.unshift(`${tag}[data-testid="${testId}"]`);
      break;
    }
    const cls = (current.getAttribute('class') ?? '')
      .split(/\s+/)
      .filter((c) => c && !c.startsWith('bg-') && /^[A-Za-z0-9_-]{1,24}$/.test(c))
      .slice(0, 2)
      .join('.');
    parts.unshift(cls ? `${tag}.${cls}` : tag);
    current = current.parentElement;
    depth++;
  }
  return parts.join(' > ').slice(0, 500);
}

export function captureSanitizedDom(root: Element, maxNodes = 250): SanitizedDomNode {
  let count = 0;

  function walk(node: Element, depth: number): SanitizedDomNode | null {
    if (count >= maxNodes || depth > 8) return null;
    const tag = node.tagName.toLowerCase();
    if (SKIP_TAGS.has(tag)) return null;

    count++;
    const masked = shouldMaskElement(node);
    const attrs: Record<string, string> = {};

    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) continue; // Strip inline event handlers
      if (!ALLOWED_ATTRS.has(name)) continue;
      if (name === 'href') {
        attrs[name] = sanitizeUrlForTelemetry(attr.value).slice(0, 200);
      } else {
        attrs[name] = redactText(attr.value).slice(0, 200);
      }
    }

    const result: SanitizedDomNode = { tag };
    if (Object.keys(attrs).length > 0) result.attrs = attrs;
    if (masked) {
      result.masked = true;
      result.text = '[MASKED]';
      return result;
    }

    // Never read raw values of input/textarea/select elements
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      const val = (node as HTMLInputElement).value ?? '';
      result.text = val ? '*'.repeat(Math.min(val.length, 12)) : '';
      result.masked = true;
      return result;
    }

    const directText = Array.from(node.childNodes)
      .filter((c) => c.nodeType === 3)
      .map((c) => c.textContent ?? '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (directText) {
      result.text = redactText(directText).slice(0, 300);
    }

    const children: SanitizedDomNode[] = [];
    for (const child of Array.from(node.children)) {
      const snap = walk(child, depth + 1);
      if (snap) children.push(snap);
      if (count >= maxNodes) break;
    }
    if (children.length > 0) result.children = children;
    return result;
  }

  return walk(root, 0) ?? { tag: 'div', text: '[EMPTY_SNAPSHOT]' };
}
