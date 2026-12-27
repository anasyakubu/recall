/** One card at six moments. `gap` is the distance to the one before in the scene, `space` the same idea as a share of the width. */
export const MOMENTS = [
  { label: 'Today', gap: 0, space: 0 }, { label: '1 day', gap: 1.18, space: 0.8 }, { label: '3 days', gap: 1.36, space: 2 },
  { label: '8 days', gap: 1.64, space: 4 }, { label: '3 weeks', gap: 2.0, space: 7 }, { label: '2 months', gap: 2.5, space: 11 },
] as const;
