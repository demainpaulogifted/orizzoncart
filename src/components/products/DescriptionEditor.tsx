'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import ProductDescription from '@/components/products/ProductDescription';

export default function DescriptionEditor(props: {
  productId: string;
  productName: string;
  initialHtml: string;
  originalSupplier: string;
}) {
  const [source, setSource] = useState(props.initialHtml || '');
  const [previewHtml, setPreviewHtml] = useState(props.initialHtml || '');
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    const t = setTimeout(async () => {
      setPreviewing(true);
      try {
        const res = await fetch('/api/products/description', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ productId: props.productId, html: source, preview: true }),
        });
        const data = await res.json();
        if (res.ok) setPreviewHtml(data.html || '');
      } catch { /* keep last preview */ } finally { setPreviewing(false); }
    }, 600);
    return () => clearTimeout(t);
  }, [source, props.productId]);

  async function save() {
    setSaving(true);
    try {
      const res = await fetch('/api/products/description', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: props.productId, html: source }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save description.');
      toast.success('Description saved. Unsafe markup was removed automatically.');
    } catch (e: any) { toast.error(e.message); } finally { setSaving(false); }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-bold">Description source (HTML or plain text)</h2>
          {props.originalSupplier && (
            <button type="button" onClick={() => setSource(props.originalSupplier)}
              className="text-xs font-bold text-purple-700 border border-purple-200 rounded-lg px-3 py-1.5 hover:bg-purple-50">
              Load original supplier content
            </button>
          )}
        </div>
        <textarea
          value={source}
          onChange={(e) => setSource(e.target.value)}
          rows={22}
          spellCheck={false}
          className="w-full rounded-xl border-2 border-gray-200 p-3 font-mono text-xs focus:border-purple-500 outline-none"
          placeholder="<h2>Product Overview</h2><p>...</p> - plain text also works"
        />
        <p className="text-xs text-gray-500">Scripts, event handlers, unsafe URLs and styling are stripped on save. Supplier images and size charts are preserved.</p>
        <button type="button" onClick={save} disabled={saving}
          className="w-full sm:w-auto px-6 py-3 bg-purple-600 text-white font-bold rounded-xl hover:bg-purple-700 disabled:opacity-50">
          {saving ? 'Saving...' : 'Save description'}
        </button>
      </div>
      <div className="space-y-3">
        <h2 className="font-bold">Storefront preview {previewing && <span className="text-xs text-gray-400">(updating...)</span>}</h2>
        <div className="bg-white rounded-2xl border p-4 sm:p-6 max-h-[70vh] overflow-y-auto">
          <h1 className="text-xl font-extrabold text-gray-900 mb-3">{props.productName}</h1>
          <ProductDescription html={previewHtml} productName={props.productName} />
        </div>
      </div>
    </div>
  );
}
