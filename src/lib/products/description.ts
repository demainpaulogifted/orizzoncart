/**
 * Server-only supplier description normalization + sanitization.
 * NEVER import this from a client component. Output is the ONLY html
 * that ProductDescription is allowed to render.
 */
import sanitizeHtml from 'sanitize-html';

const ENTITIES: Record<string, string> = {
  '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&amp;': '&',
};

function decodeEntities(input: string): string {
  return input.replace(/&(lt|gt|quot|#39|nbsp|amp);/gi, (m) => ENTITIES[m.toLowerCase()] ?? m);
}

/** Decode HTML-escaped supplier markup. Max 2 controlled passes; sanitization ALWAYS follows. */
export function normalizeSupplierHtml(raw: unknown): string {
  let html = String(raw ?? '');
  for (let i = 0; i < 2; i++) {
    if (!/&lt;\s*\/?\s*[a-z]/i.test(html)) break;
    html = decodeEntities(html);
  }
  return html;
}

export function looksLikeHtml(value: string): boolean {
  return /<[a-z][\s\S]*>/i.test(value);
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Allowlist sanitization. Scripts, handlers, styles, unsafe URLs and executable content are removed. */
export function sanitizeDescriptionHtml(html: string, productName = 'Product'): string {
  const clean = sanitizeHtml(html, {
    allowedTags: ['h2','h3','h4','h5','h6','p','br','hr','ul','ol','li','strong','b','em','i','u','s',
      'sub','sup','table','thead','tbody','tfoot','tr','td','th','caption','img','figure','figcaption',
      'blockquote','div','span','section','article','a'],
    allowedAttributes: {
      a: ['href','title'], img: ['src','alt','width','height','title','loading','decoding'],
      td: ['colspan','rowspan'], th: ['colspan','rowspan','scope'],
    },
    allowedSchemes: ['http','https'],
    allowedSchemesByTag: { img: ['http','https'], a: ['http','https'] },
    allowProtocolRelative: false,
    enforceHtmlBoundary: true,
    disallowedTagsMode: 'discard',
    transformTags: {
      h1: (_t: string, a: any) => ({ tagName: 'h2', attribs: a }),
      img: (_t: string, a: any) => {
        const src = String(a.src || '').trim();
        const safe = /^https?:\/\//i.test(src);
        return { tagName: 'img', attribs: safe
          ? { src, alt: String(a.alt || productName || 'Product image'), loading: 'lazy', decoding: 'async' }
          : { src: '' } };
      },
      a: (_t: string, a: any) => ({ tagName: 'a',
        attribs: { href: String(a.href || ''), rel: 'nofollow noopener noreferrer', target: '_blank' } }),
    } as any,
    exclusiveFilter: (frame: any) => frame.tag === 'img' && !frame.attribs?.src,
  } as sanitizeHtml.IOptions);
  return clean.trim();
}

export function htmlToPlainText(html: string, maxLength = 5000): string {
  const text = String(html || '')
    .replace(/<\s*(br|\/p|\/li|\/h[1-6]|\/tr|\/div)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/gi, (m) => ENTITIES[m.toLowerCase()] ?? ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.slice(0, maxLength);
}

export function plainTextToHtml(text: string): string {
  const paragraphs = String(text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return paragraphs.map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`).join('');
}

/** Merchant-edited or legacy plain-text content -> safe storefront html. */
export function prepareDescription(input: string, productName = 'Product'): { html: string; text: string } {
  const normalized = normalizeSupplierHtml(input);
  const html = looksLikeHtml(normalized)
    ? sanitizeDescriptionHtml(normalized, productName)
    : plainTextToHtml(normalized);
  return { html, text: htmlToPlainText(html) };
}

function stringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string' && !!v.trim()).map((v) => v.trim());
  if (typeof value !== 'string') return [];
  const s = value.trim();
  if (!s) return [];
  if (s.startsWith('[')) { try { return stringList(JSON.parse(s)); } catch { return []; } }
  return [s];
}

function lastCategory(value: unknown): string {
  const s = String(value || '');
  const parts = s.split(/[>/]/).map((p) => p.trim()).filter(Boolean);
  return parts[parts.length - 1] || '';
}

/**
 * Build a structured, professional description STRICTLY from verified CJ data.
 * No invented fabric properties, benefits, certifications or guarantees.
 */
export function buildCjDescriptionHtml(cj: any, opts: { productName: string; images?: string[] }): { html: string; text: string } {
  const name = escapeHtml(opts.productName || 'Product');
  const supplierHtml = sanitizeDescriptionHtml(normalizeSupplierHtml(cj?.description || ''), opts.productName);
  const sections: string[] = [];

  sections.push(`<section><h2>Product Overview</h2>${supplierHtml || `<p>${name}.</p>`}</section>`);

  const variants: any[] = Array.isArray(cj?.stanProducts) ? cj.stanProducts : Array.isArray(cj?.variants) ? cj.variants : [];
  const options = [...new Set(variants.map((v) => String(v.variantkey || v.variantKey || '').trim()).filter(Boolean))].slice(0, 40);
  const materials = stringList(cj?.materialNameEnSet ?? cj?.materialNameEn);
  const packing = stringList(cj?.packingNameEn);
  const weightRaw = cj?.packingWeight ?? cj?.productWeight ?? variants[0]?.variantWeight ?? variants[0]?.weight;
  const weightNum = Number(weightRaw);

  const features: string[] = [];
  if (materials.length) features.push(`Material: ${materials.join(', ')}`);
  if (options.length) features.push(`Available options: ${options.join(', ')}`);
  if (Number.isFinite(weightNum) && weightNum > 0) features.push(`Package weight: ${weightNum} g (${(weightNum / 1000).toFixed(2)} kg)`);
  if (packing.length) features.push(`Supplier packaging: ${packing.join(', ')}`);
  if (features.length) {
    sections.push(`<section><h2>Product Features</h2><ul>${features.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul></section>`);
  }

  const specs: Array<[string, string]> = [];
  const sku = String(cj?.sku || cj?.productSku || '');
  if (sku) specs.push(['Supplier SKU', sku]);
  if (materials.length) specs.push(['Material', materials.join(', ')]);
  const category = lastCategory(cj?.categoryName || cj?.category);
  if (category) specs.push(['Category', category]);
  if (weightRaw != null && String(weightRaw).trim()) specs.push(['Package weight (supplier)', `${weightRaw} g`]);
  const v0 = variants[0];
  if (v0?.variantStandard) specs.push(['Package size (supplier, mm)', String(v0.variantStandard).replace(/long=/i, 'L ').replace(/width=/i, 'x W ').replace(/height=/i, 'x H ')]);
  else if (v0?.variantLength && v0?.variantWidth && v0?.variantHeight) specs.push(['Package size (supplier, mm)', `${v0.variantLength} x ${v0.variantWidth} x ${v0.variantHeight}`]);
  if (options.length) specs.push(['Options', options.join(', ')]);
  if (specs.length) {
    sections.push(`<section><h2>Specifications</h2><table><tbody>${specs.map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`).join('')}</tbody></table></section>`);
  }

  const hasSizeChart = /<img[^>]+src="[^"]*size[^"]*"/i.test(supplierHtml) || /size\s*(chart|guide)/i.test(supplierHtml);
  if (hasSizeChart) {
    sections.push(`<section><h2>Size Guide</h2><p>The supplier's original size chart is included in the description above. Measurement units are as shown on the chart (typically cm or inches). Please compare with your own measurements before ordering.</p></section>`);
  }

  sections.push(`<section><h2>Important Information</h2><p>Sizes, colours and specifications are provided by the supplier. Please check the size chart before ordering; slight colour variation may occur between screens. Any supplier sizing or colour notes in the description above are preserved as provided.</p></section>`);

  const gallery = (opts.images || []).slice(1, 9).filter((u) => /^https?:\/\//i.test(u));
  if (gallery.length) {
    sections.push(`<section><h2>Product Gallery</h2>${gallery.map((u) => `<figure><img src="${escapeHtml(u)}" alt="${name}" loading="lazy" decoding="async"/></figure>`).join('')}</section>`);
  }

  const html = sanitizeDescriptionHtml(sections.join(''), opts.productName);
  return { html, text: htmlToPlainText(html) };
}

/** Resolve a product's display description; sanitizes legacy raw-HTML descriptions at render time. */
export function resolveProductDescription(product: any): { html: string | null; text: string } {
  const stored = typeof product?.description_html === 'string' && product.description_html.trim() ? product.description_html : null;
  const raw = String(product?.description ?? '');
  if (stored) return { html: stored, text: htmlToPlainText(stored) };
  if (looksLikeHtml(raw)) {
    const prepared = prepareDescription(raw, product?.name || 'Product');
    return { html: prepared.html, text: prepared.text };
  }
  return { html: null, text: raw };
}
