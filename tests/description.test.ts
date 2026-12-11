import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import {
  normalizeSupplierHtml, sanitizeDescriptionHtml, prepareDescription,
  buildCjDescriptionHtml, htmlToPlainText,
} from '@/lib/products/description';
import ProductDescription from '@/components/products/ProductDescription';

const CJ_HTML = '<h1>Winter Jacket</h1><p style="color:red">Warm &amp; soft</p><table><tr><th>Size</th><th>Chest</th></tr><tr><td>M</td><td>96cm</td></tr></table><img src="https://cf.cjdropshipping.com/size-chart.jpg"><ul><li>Windproof</li></ul>';

describe('description pipeline', () => {
  it('plain text becomes paragraphs, never raw markup', () => {
    const { html, text } = prepareDescription('Line one\n\nLine two', 'Jacket');
    expect(html).toContain('<p>Line one</p>');
    expect(html).toContain('<p>Line two</p>');
    expect(text).toContain('Line one');
  });
  it('valid HTML keeps structure, drops inline styling and demotes h1', () => {
    const html = sanitizeDescriptionHtml(CJ_HTML, 'Jacket');
    expect(html).toContain('<h2>Winter Jacket</h2>');
    expect(html).toContain('<table>');
    expect(html).toContain('<li>Windproof</li>');
    expect(html).not.toContain('style=');
    expect(html).not.toContain('<h1>');
  });
  it('HTML-escaped markup is decoded then sanitized', () => {
    const { html } = prepareDescription('&lt;p&gt;Hello&lt;/p&gt;&lt;img src="https://cf.cjdropshipping.com/a.jpg"&gt;', 'P');
    expect(html).toContain('<p>Hello</p>');
    expect(html).toContain('<img');
    expect(html).not.toContain('&lt;p&gt;');
  });
  it('double-escaped scripts never survive (no repeated-decode exploit)', () => {
    const { html } = prepareDescription('&amp;lt;script&amp;gt;alert(1)&amp;lt;/script&amp;gt;&lt;p&gt;ok&lt;/p&gt;', 'P');
    expect(html.toLowerCase()).not.toContain('<script');
    expect(html.toLowerCase()).not.toContain('alert(1)');
    expect(html).toContain('<p>ok</p>');
  });
  it('malformed HTML does not break rendering', () => {
    const html = sanitizeDescriptionHtml('<p>Unclosed <b>bold <img src="https://x.com/a.jpg">', 'P');
    expect(html).toContain('Unclosed');
    expect(html).toContain('<img');
  });
  it('size-chart and multiple product images are preserved with lazy loading + alt', () => {
    const html = sanitizeDescriptionHtml('<img src="https://cf.cjdropshipping.com/size-chart.jpg"><img src="https://cf.cjdropshipping.com/p2.jpg">', 'Jacket');
    expect(html.match(/<img/g)?.length).toBe(2);
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('alt="Jacket"');
  });
  it('scripts, event handlers and unsafe image URLs are removed', () => {
    const html = sanitizeDescriptionHtml('<p onclick="evil()">x</p><script>evil()</script><img src="javascript:alert(1)"><img src="data:image/svg+xml;base64,xxx"><img src="http://ok.com/a.jpg" onerror="evil()">', 'P');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('onerror');
    expect(html.toLowerCase()).not.toContain('<script');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('data:image');
    expect(html).toContain('http://ok.com/a.jpg');
  });
  it('empty description is handled', () => {
    expect(prepareDescription('', 'P').html).toBe('');
    expect(normalizeSupplierHtml(null)).toBe('');
  });
  it('merchant-edited description is sanitized on save path', () => {
    const { html } = prepareDescription('<h2>My edit</h2><iframe src="https://evil.com"></iframe><p>Keep me</p>', 'P');
    expect(html).toContain('<h2>My edit</h2>');
    expect(html).toContain('Keep me');
    expect(html).not.toContain('iframe');
  });
  it('builds structured CJ sections strictly from supplier data', () => {
    const { html } = buildCjDescriptionHtml({
      description: CJ_HTML, sku: 'CJ123', materialNameEnSet: ['Polyester'],
      categoryName: 'Clothing > Jackets', packingWeight: '800',
      stanProducts: [{ id: 'v1', variantkey: 'Black-M', sellprice: 14.26 }],
    }, { productName: 'Winter Jacket', images: ['https://a.com/1.jpg', 'https://a.com/2.jpg'] });
    expect(html).toContain('Product Overview');
    expect(html).toContain('Specifications');
    expect(html).toContain('Polyester');
    expect(html).toContain('Black-M');
    expect(html).toContain('Size Guide');
    expect(html).toContain('Product Gallery');
    expect(html).not.toContain('certified');
  });
  it('storefront renderer outputs formatted HTML, not source text; responsive CSS present', () => {
    const { html } = prepareDescription(CJ_HTML, 'Jacket');
    const out = renderToStaticMarkup(createElement(ProductDescription, { html, productName: 'Jacket' }));
    expect(out).toContain('<h2>');
    expect(out).toContain('<table>');
    expect(out).not.toContain('&lt;p&gt;');
    expect(out).toContain('max-width:100%');
    expect(out).toContain('overflow-x:auto');
  });
  it('renderer falls back to plain paragraphs for legacy non-CJ products', () => {
    const out = renderToStaticMarkup(createElement(ProductDescription, { text: 'Legacy text\n\nSecond para', productName: 'P' }));
    expect(out).toContain('<p>');
    expect(out).toContain('Second para');
  });
  it('renderer refuses unsafe html even if passed directly', () => {
    const out = renderToStaticMarkup(createElement(ProductDescription, { html: '<script>alert(1)</script><p>safe</p>', productName: 'P' }));
    expect(out).not.toContain('<script');
    expect(out).toContain('safe');
  });
  it('htmlToPlainText strips markup for SEO metadata', () => {
    expect(htmlToPlainText('<h2>Title</h2><p>Body text</p>')).toContain('Body text');
    expect(htmlToPlainText('<h2>Title</h2><p>Body text</p>')).not.toContain('<');
  });
});
