import React from 'react';
import { Check } from 'lucide-react';

/**
 * Two-column frame for the sign-in page: the form on the left, what the product
 * does on the right (hidden below `lg`). The agent app has the same component,
 * so both sign-in pages look alike.
 */
const AuthShell: React.FC<{
  title: string;
  points: string[];
  children: React.ReactNode;
}> = ({ title, points, children }) => (
  <div className="mx-auto grid w-full max-w-5xl overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-[0_4px_24px_-8px_rgba(15,23,42,0.12)] lg:grid-cols-[1.1fr_1fr]">
    <div className="flex flex-col justify-center px-6 py-8 sm:px-12 sm:py-10">{children}</div>

    <aside className="hidden flex-col justify-center bg-brand-800 px-12 py-10 text-white lg:flex">
      <h2 className="text-2xl font-semibold leading-snug">{title}</h2>
      <ul className="mt-6 space-y-4">
        {points.map((point) => (
          <li key={point} className="flex gap-3 text-[15px] leading-6 text-white/95">
            <span aria-hidden="true" className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/15">
              <Check size={13} strokeWidth={3} />
            </span>
            {point}
          </li>
        ))}
      </ul>
    </aside>
  </div>
);

export default AuthShell;
