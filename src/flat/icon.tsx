import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'

// Font Awesome's icon, drawn straight from its path, for the pre-drawn card,
// which leaves out Font Awesome's own runtime to stay small. Stands in for
// @fortawesome/react-fontawesome in that build only, see vite.flat.config.ts.
export function FontAwesomeIcon({ icon, className }: { icon: IconDefinition; className?: string }) {
  const [width, height, , , path] = icon.icon
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      style={{ height: '1em', width: 'auto', verticalAlign: '-0.125em', overflow: 'visible' }}
      aria-hidden
    >
      {(Array.isArray(path) ? path : [path]).map(d => (
        <path key={d} d={d} fill="currentColor" />
      ))}
    </svg>
  )
}
