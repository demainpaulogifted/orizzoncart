'use client';

/**
 * Reusable storefront description renderer.
 * SECURITY CONTRACT: `html` must come from the server-side pipeline
 * (sanitizeDescriptionHtml / prepareDescription / /api/products/description).
 * A client-side guard additionally refuses obviously unsafe markup.
 */
import { useState } from 'react';

const UNSAFE = /<\s*(script|iframe|object|embed|form|style|link|meta|svg|math)\b|on\w+\s*=|javascript\s*:/i;

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function ProductDescription(props: {
  html?: string | null;
  text?: string | null;
  productName?: string;
  className?: string;
  collapsedHeight?: number;
}) {
  const { html, text, productName, className = '', collapsedHeight = 460 } = props;
  const [expanded, setExpanded] = useState(false);

  const rawHtml = String(html || '').trim();
  const safeHtml = rawHtml && !UNSAFE.test(rawHtml) ? rawHtml : '';
  const plain = String(text || '').trim() || (rawHtml ? stripTags(rawHtml) : '');
  const long = (safeHtml || plain).length > 1400;
  const collapsed = long && !expanded;

  const css = `
.oz-desc{font-size:15px;color:#374151;overflow-wrap:anywhere}
.oz-desc h2{font-size:1.15rem;font-weight:800;color:#111827;margin:24px 0 10px}
.oz-desc h3{font-size:1.02rem;font-weight:700;color:#111827;margin:18px 0 8px}
.oz-desc h4,.oz-desc h5,.oz-desc h6{font-weight:700;color:#111827;margin:14px 0 6px}
.oz-desc p{margin:10px 0;line-height:1.7}
.oz-desc ul,.oz-desc ol{padding-left:22px;margin:10px 0}
.oz-desc ul{list-style:disc}.oz-desc ol{list-style:decimal}
.oz-desc li{margin:6px 0;line-height:1.6}
.oz-desc img{max-width:100%;height:auto;display:block;margin:12px auto;border-radius:12px}
.oz-desc figure{margin:14px 0}
.oz-desc figcaption{font-size:12px;color:#6b7280;text-align:center;margin-top:4px}
.oz-desc table{width:100%;border-collapse:collapse;margin:12px 0;display:block;overflow-x:auto;-webkit-overflow-scrolling:touch}
.oz-desc th,.oz-desc td{border:1px solid #e5e7eb;padding:8px 10px;font-size:14px;text-align:left;vertical-align:top}
.oz-desc th{background:#f9fafb;font-weight:700;color:#111827;white-space:nowrap}
.oz-desc blockquote{border-left:3px solid #7c3aed;padding-left:12px;color:#4b5563;margin:12px 0}
.oz-desc a{color:#7c3aed;text-decoration:underline}
.oz-desc hr{border:0;border-top:1px solid #e5e7eb;margin:18px 0}
`;

  return (
    <div className={className}>
      <style>{css}</style>
      {safeHtml ? (
        <div className="relative">
          <div
            className="oz-desc"
            style={collapsed ? { maxHeight: collapsedHeight, overflow: 'hidden' } : undefined}
            dangerouslySetInnerHTML={{ __html: safeHtml }}
          />
          {collapsed && (
            <div className="absolute bottom-0 left-0 right-0 h-24 bg-gradient-to-t from-white to-transparent pointer-events-none" />
          )}
          {long && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="mt-3 w-full sm:w-auto px-5 py-2.5 rounded-xl border border-purple-200 bg-purple-50 text-purple-700 text-sm font-bold hover:bg-purple-100"
            >
              {expanded ? 'Show less' : 'Read full description'}
            </button>
          )}
        </div>
      ) : plain ? (
        <div className="oz-desc">
          {plain.split(/\n{2,}/).map((p, i) => (
            <p key={i}>{p.split('\n').map((line, j) => (
              <span key={j}>{j > 0 && <br />}{line}</span>
            ))}</p>
          ))}
        </div>
      ) : (
        <p className="text-sm text-gray-500">No description available{productName ? ` for ${productName}` : ''}.</p>
      )}
    </div>
  );
}

export default ProductDescription;
