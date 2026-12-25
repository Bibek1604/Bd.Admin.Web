import React from 'react';
import { cn } from '../../utils/cn';

interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  size?: 'sm' | 'md' | 'lg';
}

// pointer-coarse: 44px touch targets on phones/tablets without changing the
// desktop (mouse) layout. Same rule in Button, Page and Pagination.
const sizeMap: Record<string, string> = {
  sm: 'h-8 pointer-coarse:h-11 px-2.5 text-[13px]',
  md: 'h-10 pointer-coarse:h-11 px-3 text-sm',
  lg: 'h-11 px-3.5 text-sm',
};

const Input = React.forwardRef<HTMLInputElement, InputProps>(({ size = 'md', className, ...props }, ref) => (
  <input
    {...props}
    ref={ref}
    className={cn(
      'w-full rounded-[var(--radius-control)] border border-surface-300 bg-white text-slate-800 outline-none transition-colors',
      'placeholder:text-slate-500 focus:border-brand-700 focus:bg-white',
      'disabled:cursor-not-allowed disabled:bg-surface-100 disabled:text-slate-500',
      sizeMap[size],
      className,
    )}
  />
));

Input.displayName = 'Input';

export default Input;
