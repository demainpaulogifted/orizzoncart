'use client';

import Link from 'next/link';

export function ProductCardAddButton({
  productId,
  storeSlug,
  productSlug,
}: {
  productId: string;
  storeSlug: string;
  productSlug: string;
}) {
  void productId;
  void storeSlug;

  return (
    <Link
      href={`/marketplace/p/${productSlug}`}
      className="w-full mt-2 rounded-lg bg-purple-700 hover:bg-purple-800 text-white py-2.5 text-xs font-bold flex items-center justify-center gap-2 active:scale-95"
    >
      View product
    </Link>
  );
}
