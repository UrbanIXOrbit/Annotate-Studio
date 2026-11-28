/** Per-card properties: each card owns its own definitions and values. */

export const PROPERTY_TYPES = ['text', 'select', 'date', 'number'] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const SELECT_COLORS = [
  '#3B82F6', '#DB2777', '#16A34A', '#EA580C',
  '#7C3AED', '#0891B2', '#CA8A04', '#DC2626',
];

/** A property defined on one card. The `id` is only local to that card. */
export interface CardProperty {
  id: string;
  name: string;
  type: PropertyType;
  options: string[];
  colors: Record<string, string>;
  value: string;
}

/** Migrate a legacy global-style property object into per-card definitions. */
export function legacyProperties(values: Record<string, string>): CardProperty[] {
  return Object.entries(values).map(([name, value], index) => ({
    id: `legacy-${index}`,
    name: name.slice(0, 60),
    type: 'text' as const,
    options: [],
    colors: {},
    value: value.slice(0, 200),
  }));
}

export function sanitizeCardProperties(raw: unknown): CardProperty[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: CardProperty[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const data = item as Record<string, unknown>;
    const id = typeof data.id === 'string' && data.id.trim() ? data.id : null;
    const name = typeof data.name === 'string' ? data.name.trim().slice(0, 60) : '';
    if (!id || !name || seen.has(id)) continue;
    const type = PROPERTY_TYPES.includes(data.type as PropertyType) ? data.type as PropertyType : 'text';
    const options = type === 'select' && Array.isArray(data.options)
      ? [...new Set(data.options.filter((value): value is string => typeof value === 'string' && !!value.trim()).map((value) => value.trim().slice(0, 60)))].slice(0, 30)
      : [];
    const colors: Record<string, string> = {};
    if (type === 'select' && data.colors && typeof data.colors === 'object') {
      for (const [value, color] of Object.entries(data.colors)) {
        if (SELECT_COLORS.includes(color as string) && options.includes(value)) colors[value] = color;
      }
    }
    options.forEach((option, index) => {
      if (!colors[option]) colors[option] = SELECT_COLORS[index % SELECT_COLORS.length];
    });
    seen.add(id);
    result.push({
      id, name, type, options, colors,
      value: normalizePropertyValue({ id, name, type, options, colors, value: '' }, data.value),
    });
  }
  return result.slice(0, 40);
}

/** Validate a value against its property definition. */
export function normalizePropertyValue(property: CardProperty, value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim().slice(0, 200);
  if (!trimmed) return '';
  if (property.type === 'select') return property.options.includes(trimmed) ? trimmed : '';
  if (property.type === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : '';
  if (property.type === 'number') return Number.isFinite(Number(trimmed)) ? String(Number(trimmed)) : '';
  return trimmed;
}
