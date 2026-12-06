import React from 'react';
import type { GrammarEntryDetail } from '../types';

interface YomitanRendererProps {
  detail: GrammarEntryDetail;
  onNavigateQuery: (query: string) => void;
}

function camelToKebab(str: string): string {
  return str.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

function buildDataAttrs(data?: Record<string, string>): Record<string, string> {
  if (!data) return {};
  const attrs: Record<string, string> = {};
  for (const [k, v] of Object.entries(data)) {
    attrs[`data-sc-${camelToKebab(k)}`] = v;
  }
  return attrs;
}

function sanitizeInlineStyle(style?: Record<string, string>): React.CSSProperties | undefined {
  if (!style) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(style)) {
    // Convert kebab-case to camelCase for React style object
    const camel = k.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
    out[camel] = v;
  }
  return out as React.CSSProperties;
}

function renderNode(
  node: unknown,
  key: string,
  onNavigateQuery: (query: string) => void
): React.ReactNode {
  if (node == null) return null;
  if (typeof node === 'string' || typeof node === 'number') {
    return node;
  }
  if (Array.isArray(node)) {
    return node.map((child, idx) => (
      <React.Fragment key={`${key}-${idx}`}>
        {renderNode(child, `${key}-${idx}`, onNavigateQuery)}
      </React.Fragment>
    ));
  }
  if (typeof node !== 'object') return null;

  const obj = node as Record<string, unknown>;

  if (obj.type === 'structured-content' && obj.content !== undefined) {
    return renderNode(obj.content, `${key}-sc`, onNavigateQuery);
  }

  const tag = typeof obj.tag === 'string' ? obj.tag.toLowerCase() : 'span';
  const dataAttrs = buildDataAttrs(obj.data as Record<string, string> | undefined);
  const style = sanitizeInlineStyle(obj.style as Record<string, string> | undefined);
  const title = typeof obj.title === 'string' ? obj.title : undefined;
  const lang = typeof obj.lang === 'string' ? obj.lang : undefined;

  if (tag === 'br') {
    return <br key={key} />;
  }

  if (tag === 'img') {
    const src = typeof obj.src === 'string' ? obj.src : '';
    if (!src) return null;
    const alt = typeof obj.alt === 'string' ? obj.alt : '';
    return (
      <img
        key={key}
        src={src}
        alt={alt}
        className="yomitan-img"
        style={style}
        {...dataAttrs}
      />
    );
  }

  const children = renderNode(obj.content, `${key}-c`, onNavigateQuery);

  if (tag === 'a') {
    const href = typeof obj.href === 'string' ? obj.href : '';
    if (href.includes('query=')) {
      const m = href.match(/[?&]query=([^&]+)/);
      const q = m ? decodeURIComponent(m[1]) : '';
      return (
        <button
          key={key}
          type="button"
          className="yomitan-internal-link"
          onClick={() => q && onNavigateQuery(q)}
          style={style}
          title={title}
          {...dataAttrs}
        >
          {children}
        </button>
      );
    }
    return (
      <a
        key={key}
        href={href}
        target="_blank"
        rel="noreferrer"
        className="yomitan-ext-link"
        style={style}
        title={title}
        {...dataAttrs}
      >
        {children}
      </a>
    );
  }

  if (tag === 'details') {
    // Open the first source block by default if marked open, otherwise keep collapsible clean
    return (
      <details key={key} open={Boolean(obj.open)} style={style} {...dataAttrs}>
        {children}
      </details>
    );
  }

  const allowedTags = new Set([
    'div', 'span', 'p', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
    'summary', 'ruby', 'rt', 'rp', 'em', 'strong', 'b', 'i', 'u', 's', 'sub', 'sup', 'small',
    'blockquote', 'hr', 'h1', 'h2', 'h3', 'h4', 'dl', 'dt', 'dd',
  ]);

  const safeTag = allowedTags.has(tag) ? tag : 'div';
  const extraProps: Record<string, unknown> = {
    style,
    title,
    lang,
    ...dataAttrs,
  };
  if (typeof obj.colSpan === 'number') extraProps.colSpan = obj.colSpan;
  if (typeof obj.rowSpan === 'number') extraProps.rowSpan = obj.rowSpan;

  return React.createElement(safeTag, { key, ...extraProps }, children);
}

export const YomitanRenderer: React.FC<YomitanRendererProps> = ({ detail, onNavigateQuery }) => {
  return (
    <div className="yomitan-entry-root" data-dictionary="Bee's Ultimate Grammar Dictionary">
      {detail.stylesCss && (
        <style>{`.yomitan-entry-root {\n${detail.stylesCss}\n}`}</style>
      )}
      {detail.definitions.map((def, defIdx) => (
        <div key={`${def.expression}-${defIdx}`} className="yomitan-def-block">
          {detail.definitions.length > 1 && def.expression !== detail.headword && (
            <div className="yomitan-crossref-banner">
              {def.expression} {def.reading ? `(${def.reading})` : ''}
            </div>
          )}
          {def.glossary.map((item, gIdx) => (
            <div key={`${defIdx}-${gIdx}`} className="yomitan-glossary-item">
              {renderNode(item, `def-${defIdx}-${gIdx}`, onNavigateQuery)}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};
