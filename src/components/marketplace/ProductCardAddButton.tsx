'use client';

import Link from 'next/link';

export function ProductCardAddButton({
  productSlug,
}: {
  productId: string;
  storeSlug: string;
  productSlug: string;
}) {
  return (
    <Link
      href={`/marketplace/p/${productSlug}`}
      className="w-full mt-2 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-800 py-2.5 text-xs font-bold flex items-center justify-center gap-2 active:scale-95 transition"
    >
      View product →
    </Link>
  );
}
