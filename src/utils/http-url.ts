export function normalizeHttpUrl(value?: string) {
  const candidate = value?.trim();
  if (!candidate) return '';
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function originOfHttpUrl(value: string) {
  try {
    return new URL(value).origin;
  } catch {
    return '';
  }
}
