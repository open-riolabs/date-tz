import { canonicalLink, deprecatedTimeZones, etc } from "./canonical-link";

/**
 * How timezone identifiers are named, in two halves that must not be mixed:
 * the name a date carries, which is the same on every runtime, and the name
 * handed to `Intl`, which is whatever the runtime at hand understands.
 *
 * What a date carries is stored, sent over the wire and read by others, so
 * asking the runtime for it is what used to go wrong. ICU lists the names
 * CLDR froze years ago — `Asia/Saigon`, `Europe/Kiev` — and preferring a
 * listed name turned correct identifiers into retired ones, which MongoDB
 * refuses. Other runtimes list the current names, so the answer also depended
 * on where the code ran.
 *
 * This module imports nothing but data: both `DateTz` and `TzExceptions`
 * resolve names here, and neither can import the other.
 */

const links = new Map<string, string>(Object.entries(canonicalLink));
const fixedOffsets = new Set<string>(etc);

/** The identifier at the end of a chain of links, or the name itself. */
function followLinks(timezone: string): string {
  let target = timezone;
  while (links.has(target)) target = links.get(target);
  return target;
}

/** Deprecated name to canonical name. */
const canonicalNames = new Map<string, string>();

/** Canonical name to the deprecated names it replaced. */
const deprecatedNames = new Map<string, string[]>();

for (const deprecated of deprecatedTimeZones) {
  const canonical = followLinks(deprecated);
  canonicalNames.set(deprecated, canonical);
  deprecatedNames.set(canonical, [...deprecatedNames.get(canonical) ?? [], deprecated]);
}

/**
 * Replaces a deprecated identifier with its canonical one. Anything else,
 * links that are not deprecated included, comes back untouched, and nothing
 * is checked: use {@link normalizeTimeZone} to reject unknown identifiers.
 *
 * @param timezone - The identifier to look up.
 */
export function canonicalTimeZone(timezone: string): string {
  return canonicalNames.get(timezone) ?? timezone;
}

/** What each identifier is called in this runtime. Only valid ones get in. */
const intlNames = new Map<string, string>();

function intlAccepts(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

/**
 * The name to hand `Intl` for a zone: the identifier itself wherever the
 * runtime knows it, and otherwise another name for the same zone.
 *
 * A runtime older than a rename only knows the old name, and throws a
 * RangeError at the new one: `Europe/Kyiv` is from 2022, `Pacific/Kanton`
 * from 2021 and `America/Nuuk` from 2020. The substitute stays between this
 * library and `Intl`, and never becomes the name a date carries.
 *
 * @param timezone - The identifier to look up.
 * @returns The name to use, or undefined when the runtime knows none.
 */
export function intlTimeZone(timezone: string): string | undefined {
  let name = intlNames.get(timezone);
  if (name === undefined) {
    name = [timezone, followLinks(timezone), ...deprecatedNames.get(timezone) ?? []].find(intlAccepts);
    if (name !== undefined) intlNames.set(timezone, name);
  }
  return name;
}

/**
 * Resolves an identifier to the one dates carry. Every entry point that takes
 * a timezone goes through here.
 *
 * Deprecated identifiers become canonical and every other valid one is kept
 * as it is, on every runtime. The runtime only decides whether an identifier
 * exists, never what it is called.
 *
 * @param timezone - The identifier to resolve. Defaults to 'Etc/UTC'.
 * @throws Error if the runtime does not know the zone under any name.
 */
export function normalizeTimeZone(timezone?: string): string {
  if (!timezone || timezone === 'UTC') return 'Etc/UTC';

  const name = canonicalTimeZone(timezone);
  if (fixedOffsets.has(name) || intlTimeZone(name) !== undefined) return name;

  throw new Error(`Invalid timezone: ${timezone}`);
}
