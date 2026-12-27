export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
/** Blocks keep one color in both themes, always under dark ink. Written out so that Tailwind can find the class names. */
export const BLOCK = { sun: 'bg-sun', lilac: 'bg-lilac', sage: 'bg-sage', coral: 'bg-coral', sky: 'bg-sky', sand: 'bg-sand' } as const;
