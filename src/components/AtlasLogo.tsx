import React from 'react';

interface AtlasLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function AtlasLogo({ size = 'md', className = '' }: AtlasLogoProps) {
  const sizeClass =
    size === 'lg'
      ? 'text-3xl sm:text-4xl'
      : size === 'sm'
        ? 'text-lg'
        : 'text-xl sm:text-2xl';

  return (
    <span
      className={`font-serif tracking-tight leading-none inline-flex items-baseline select-none ${sizeClass} ${className}`}
    >
      <span className="font-semibold text-[#C45D28]">Atlas</span>
      <span className="font-semibold italic text-[#8E352E] ml-0.5">Trails</span>
    </span>
  );
}
