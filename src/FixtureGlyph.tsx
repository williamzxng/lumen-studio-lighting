import type { Fixture } from './lighting'

// Each drawing shows the emitting or reflecting face in amber, in the same
// three-quarter view as the fixtures on the set.
const fixtures: Record<Fixture, [face: string, housing: string]> = {
  Softbox: ['M3 5l12-2v18L3 19Z', 'M15 3l6 6v6l-6 6M21 9l-6 2M21 15l-6-2'],
  Octabox: ['M7 4l6-1 5 5v8l-5 5-6-1-5-5V9Z', 'M13 3l6 3 3 4v4l-3 4-6 3M18 8l4 2M18 16l4-2'],
  Stripbox: ['M5 3l6-1v20l-6-1Z', 'M11 2l8 6v8l-8 6M19 8l-8 2M19 16l-8-2'],
  Fresnel: [
    'M10 12a2.5 5 0 1 1-5 0 2.5 5 0 1 1 5 0Z',
    'M8 7h11l2 2v6l-2 2H8M6 7 3 3h7l2 4M6 17l-3 4h7l2-4M15 10v4M18 10v4',
  ],
  'LED panel': [
    'M2 6l16-2v16L2 18Z',
    'M18 4l4 2v12l-4 2M6 10h.1M10 10h.1M14 10h.1M6 14h.1M10 14h.1M14 14h.1',
  ],
  Tube: ['M10 5h4v14h-4Z', 'M10 5V3q2-1 4 0v2M10 19v2q2 1 4 0v-2M8 8H5M8 16H5M16 8h3M16 16h3'],
  'Bare bulb': [
    'M9 16c0-3-4-4-4-8a7 6.5 0 1 1 14 0c0 4-4 5-4 8Z',
    'M9 19h6M11 22h2M12 16v-6l-2-2M12 10l2-2',
  ],
  Reflector: ['M18 12a7 10 18 1 1-14 0 7 10 18 1 1 14 0Z', 'M5 16c-1-3 1-8 4-10M17 17h3v5'],
  'Black flag': ['M3 6l13-3v14L3 20Z', 'M16 10h5v12M18 12h4M5 10l2-2M5 14l7-7'],
}

export function FixtureGlyph({ type, size }: { type: Fixture; size: number }) {
  const [face, housing] = fixtures[type]
  return (
    <svg
      className="fixture-glyph"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      stroke="currentColor"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={face} fill="currentColor" fillOpacity={type === 'Black flag' ? 0.04 : 0.18} />
      <path d={housing} opacity=".82" />
    </svg>
  )
}
