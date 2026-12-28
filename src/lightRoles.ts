// Show the four most common choices first. Learn builds the face lighting
// before the accents and background, with ties in the user's original order.
export const lessonOrder = {
  Key: 0,
  Fill: 1,
  Rim: 3,
  Backdrop: 5,
  'Left edge': 4,
  'Right edge': 4,
  'Top edge': 4,
  Edge: 4,
  'Lower fill': 2,
  Ember: 4,
}
export type LightRole = keyof typeof lessonOrder
export const lightRoles = Object.keys(lessonOrder) as LightRole[]

const aliases = new Map<string, LightRole>([
  ['main', 'Key'],
  ['back', 'Rim'],
  ['backlight', 'Rim'],
  ['hair', 'Top edge'],
  ['accent', 'Edge'],
  ['kicker', 'Edge'],
  ['background', 'Backdrop'],
])
export const normalizeName = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()

// Match whole names, including numbered duplicates such as “Fill light 2”.
// Preserve the user's exact label for display, export and editing.
export function lightRole(name: string): LightRole | undefined {
  const text = normalizeName(name)
    .replace(/ #?\d+$/, '')
    .replace(/ light$/, '')
  return lightRoles.find((role) => role.toLowerCase() === text) ?? aliases.get(text)
}
