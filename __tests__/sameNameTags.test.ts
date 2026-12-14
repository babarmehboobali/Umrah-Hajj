import { displayNameFor, disambiguateList, idTag, nameCounts } from '../src/features/profile/sameNameTags';

describe('v11.3 same-name tags', () => {
  const members = {
    14821: { memberId: 14821, name: 'Mehboob' },
    23307: { memberId: 23307, name: ' mehboob ' },
    3001: { memberId: 3001, name: 'Qadeer' },
    999: { memberId: 999, name: 'Ali' },
  };
  it('tags only colliding names', () => {
    expect(displayNameFor(14821, members, 'x')).toBe('Mehboob ·4821');
    expect(displayNameFor(23307, members, 'x')).toBe('mehboob ·3307');
    expect(displayNameFor(3001, members, 'x')).toBe('Qadeer');
  });
  it('counts my own name as a collision', () => {
    expect(displayNameFor(3001, members, 'x', 'Qadeer')).toBe('Qadeer ·3001');
    expect(displayNameFor(999, members, 'x', 'Qadeer')).toBe('Ali');
  });
  it('pads short ids and handles unknown members', () => {
    expect(idTag(7)).toBe('0007');
    expect(displayNameFor(5, members, 'Bilal')).toBe('Bilal');
    expect(displayNameFor(6, members, '')).toBe('? ·0006');
  });
  it('is cached per map and scales to 1000 members', () => {
    const big: Record<number, { memberId: number; name: string }> = {};
    for (let i = 0; i < 1000; i++) big[10000 + i] = { memberId: 10000 + i, name: i % 20 === 0 ? 'Mehboob' : `P${i}` };
    const t0 = Date.now();
    let tagged = 0;
    for (const id of Object.keys(big)) if (displayNameFor(Number(id), big, '').includes('·')) tagged++;
    expect(tagged).toBe(50);
    expect(Date.now() - t0).toBeLessThan(200);
    expect(nameCounts(big)).toBe(nameCounts(big));
  });
  it('disambiguates plain lists', () => {
    const rows = disambiguateList([{ memberId: 11111, name: 'A' }, { memberId: 22222, name: 'A' }, { memberId: 3, name: 'B' }]);
    expect(rows.map((r) => r.shown)).toEqual(['A ·1111', 'A ·2222', 'B']);
  });
});
