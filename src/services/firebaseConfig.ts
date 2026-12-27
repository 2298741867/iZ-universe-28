export function isUsableFirebaseApiKey(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const key = value.trim();
  if (!key) return false;
  if (key.startsWith('REPLACE_') || key.startsWith('MY_')) return false;
  return true;
}

export function resolveFirebaseApiKey(
  configKey: unknown,
  envKey: unknown
): string {
  if (isUsableFirebaseApiKey(configKey)) return configKey.trim();
  if (isUsableFirebaseApiKey(envKey)) return envKey.trim();
  return '';
}
