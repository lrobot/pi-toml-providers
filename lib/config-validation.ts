export type ConfigObject = Record<string, any>;

export const LAUNCHER_FIELD_PREFIXES = ["cld_", "codex_", "cdx_"];

/** True only for fields owned by launchers sharing the instance TOML file. */
export function isLauncherField(key: string): boolean {
  return LAUNCHER_FIELD_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function checkKeys(
  raw: ConfigObject,
  allowed: string[],
  where: string,
  ConfigValidationError: new (message: string) => Error,
  allowLauncherFields = false,
): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(raw)) {
    // Ignore launcher fields only where the caller explicitly allows them.
    // Nested Pi model/wire/provider validation remains strict.
    if (!allowedSet.has(key) && !key.startsWith("x-") && !(allowLauncherFields && isLauncherField(key))) {
      throw new ConfigValidationError(`${where}: unknown key "${key}"`);
    }
  }
}
