/** Display form for enum-like values (`in_progress` -> `In progress`, `high` -> `High`). */
export const titleCase = (value?: string | null): string => {
  const text = String(value ?? '').replace(/[_]+/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
};
