'use client';
import { useState } from 'react';

/** Product image with lazy loading + graceful placeholder when the source fails. */
export function SafeImage({
  src, alt, className = '', fill = false, onClick,
}: {
  src: string | null | undefined; alt: string; className?: string; fill?: boolean;
  onClick?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div
        aria-label={alt}
        className={(fill ? 'absolute inset-0 ' : '') + 'flex h-full w-full items-center justify-center bg-gray-100 text-3xl text-gray-300 ' + className}
      >
        📦
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading='lazy'
      decoding='async'
      onClick={onClick}
      onError={() => setFailed(true)}
      className={(fill ? 'absolute inset-0 h-full w-full object-cover ' : '') + className}
    />
  );
}
