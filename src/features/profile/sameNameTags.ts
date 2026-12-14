/**
 * v11.3.0 same-name tags: when two or more people in the group share a name ("Mehboob", "Mehboob"), each gets a
 * short suffix from the last 4 digits of their member id — "Mehboob ·4821". Names that are unique stay clean.
 * Cached per members-map reference, so a list of 1000 members costs O(n) once, not O(n²).
 */
import type { MemberInfo } from '@/mesh/MeshProtocol';

type MemberMap = Record<number, Pick<MemberInfo, 'memberId' | 'name'>>;

export function normName(n: string | undefined | null): string {
  return (n ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

export function idTag(memberId: number): string {
  const digits = String(Math.abs(Math.trunc(memberId)));
  return digits.slice(-4).padStart(4, '0');
}

export function withTag(name: string, memberId: number): string {
  return `${name} ·${idTag(memberId)}`;
}

const cache = new WeakMap<object, { self: string; counts: Map<string, number> }>();

export function nameCounts(members: MemberMap, selfName?: string): Map<string, number> {
  const self = normName(selfName);
  const hit = cache.get(members);
  if (hit && hit.self === self) return hit.counts;
  const counts = new Map<string, number>();
  for (const m of Object.values(members)) {
    const k = normName(m.name);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  if (self) counts.set(self, (counts.get(self) ?? 0) + 1);
  cache.set(members, { self, counts });
  return counts;
}

/** The name to show for `memberId`; tagged only if another member (or I) use the same name. */
export function displayNameFor(memberId: number, members: MemberMap, fallback: string, selfName?: string): string {
  const name = (members[memberId]?.name || fallback || '').trim();
  if (!name) return withTag('?', memberId);
  const n = nameCounts(members, selfName).get(normName(name)) ?? 0;
  return n > 1 ? withTag(name, memberId) : name;
}

/** For lists that are not keyed by a members map (e.g. QR join preview). */
export function disambiguateList<T extends { memberId: number; name: string }>(rows: T[]): (T & { shown: string })[] {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(normName(r.name), (counts.get(normName(r.name)) ?? 0) + 1);
  return rows.map((r) => ({ ...r, shown: (counts.get(normName(r.name)) ?? 0) > 1 ? withTag(r.name, r.memberId) : r.name }));
}
