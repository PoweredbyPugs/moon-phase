import { describe, it, expect } from 'vitest';
import {
    calculateKi, calculateKiAll, calculateKiExact, calculateKiFromSun, calculateKiYear,
    calculatePersonalCycle, formatKiReport, kiTrigram,
} from '../techniques/ki';
import {
    allHexagramBindings, castHexagram, castLine, dayHexagram, formatCast, getHexagram,
    hexagramLineQuery, hexagramNumberFromBits, hourBranchNumber, manualHexagram,
    plumBlossomFromNumbers, plumBlossomNumbers, renderHexagram, yearBranchNumber,
} from '../techniques/hexagram';

/* ── Ki ── */

describe('Ki: calculateKiYear', () => {
    it('handles the Lichun (Feb 4) boundary', () => {
        // Feb 3 belongs to PREVIOUS Ki year
        expect(calculateKiYear(1986, 2, 3)).toBe(calculateKiYear(1985, 6, 1));
        // Feb 4 starts the new Ki year
        expect(calculateKiYear(1986, 2, 4)).toBe(calculateKiYear(1986, 6, 1));
    });
    it('matches known year-Ki values', () => {
        // 1986 → year Ki 5 (per Stella's YEAR_TABLE)
        expect(calculateKiYear(1986, 5, 1)).toBe(5);
        // 2026 → year Ki 1 (per Stella's YEAR_TABLE)
        expect(calculateKiYear(2026, 6, 1)).toBe(1);
    });
    it('extrapolates outside table', () => {
        // Cycle is 9 years; 2026 = 1, so 2035 should also be 1
        expect(calculateKiYear(2035, 6, 1)).toBe(1);
    });
});

describe('Ki: calculateKi canonical fixture', () => {
    it('1986-05-01 → 5.9.1 (Stella reference)', () => {
        const result = calculateKi(new Date(1986, 4, 1));  // May 1, 1986
        expect(result.sequence).toBe('5.9.1');
        expect(result.yearKi).toBe(5);
        expect(result.monthKi).toBe(9);
        expect(result.thirdKi).toBe(1);
    });
    it('attaches trigram info', () => {
        const result = calculateKi(new Date(1986, 4, 1));
        expect(result.year.name).toBe('Center');
        expect(result.year.trigram).toBe('☯');
        expect(result.month.name).toBe('Fire');
        expect(result.third.name).toBe('Water');
    });
});

describe('Ki: calculateKiAll edge cases', () => {
    it('handles the Dec→Jan month-range wraparound', () => {
        // Dec 31 and Jan 3 both fall in the Dec 7 – Jan 4 range
        const [, m1] = calculateKiAll(2025, 12, 31);
        const [, m2] = calculateKiAll(2026, 1, 3);
        expect(typeof m1).toBe('number');
        expect(typeof m2).toBe('number');
    });
});

describe('Ki: exact boundaries from the Sun', () => {
    it('agrees with the table well inside a Ki month', () => {
        // 1986-05-01: Sun at 11° Taurus (41°) → 5.9.1
        expect(calculateKiFromSun(1986, 5, 41.08)).toEqual([5, 9, 1]);
        // 2026-12-10: Sun at 19° Sagittarius (259°) → 1.7.8
        expect(calculateKiFromSun(2026, 12, 259.11)).toEqual(calculateKiAll(2026, 12, 10));
    });

    it('turns the month when the Sun passes 15° of a sign, not on a fixed date', () => {
        // 2026-03-05: the Sun reaches 345° (15° Pisces) during the day.
        expect(calculateKiFromSun(2026, 3, 344.9)).toEqual([1, 8, 7]);   // still the Lichun month
        expect(calculateKiFromSun(2026, 3, 345.1)).toEqual([1, 7, 8]);   // already the next one
        // The fixed table gives the old month for the whole day.
        expect(calculateKiAll(2026, 3, 5)).toEqual([1, 8, 7]);
    });

    it('turns the year at 315° (Lichun)', () => {
        expect(calculateKiFromSun(2026, 2, 314.9)[0]).toBe(2);   // still the 2025 Ki year
        expect(calculateKiFromSun(2026, 2, 315.1)[0]).toBe(1);   // 2026 Ki year
        expect(calculateKiFromSun(2026, 1, 290)[0]).toBe(2);     // January belongs to 2025
        expect(calculateKiFromSun(2026, 12, 275)[0]).toBe(1);    // late December is still 2026
    });

    it('covers every month of a Ki year in the same order as the table', () => {
        const table: Array<[number, number, number]> = [
            [2026, 2, 20], [2026, 3, 20], [2026, 4, 20], [2026, 5, 20], [2026, 6, 20], [2026, 7, 20],
            [2026, 8, 20], [2026, 9, 20], [2026, 10, 20], [2026, 11, 20], [2026, 12, 20], [2027, 1, 20],
        ];
        table.forEach(([y, m, d], i) => {
            const sunLon = (315 + 30 * i + 15) % 360;   // mid-month
            expect(calculateKiFromSun(y, m, sunLon)).toEqual(calculateKiAll(y, m, d));
        });
    });

    it('marks the result as exact and says so in the report', () => {
        const ki = calculateKiExact(new Date(2026, 2, 5, 12, 0), 345.1);
        expect(ki.sequence).toBe('1.7.8');
        expect(ki.exact).toBe(true);
        expect(formatKiReport(ki)).toContain('Exact');
        expect(formatKiReport(calculateKi(new Date(2026, 2, 5)))).toContain('Approximate');
    });

    it('feeds an exact global Ki into the personal cycle', () => {
        const exact = calculateKiExact(new Date(2026, 2, 5, 12, 0), 345.1);
        const cycle = calculatePersonalCycle(5, new Date(2026, 2, 5, 12, 0), exact);
        expect(cycle.globalMonth).toBe(7);
        expect(cycle.personalYear).toBe(9);
        expect(cycle.personalMonth).toBe(3);   // Stella: natal 5 in a 1.7 period
    });
});

describe('Ki: calculatePersonalCycle', () => {
    it('produces values 1-9 for both personal year and month', () => {
        const cycle = calculatePersonalCycle(5, new Date(2026, 5, 17));
        expect(cycle.personalYear).toBeGreaterThanOrEqual(1);
        expect(cycle.personalYear).toBeLessThanOrEqual(9);
        expect(cycle.personalMonth).toBeGreaterThanOrEqual(1);
        expect(cycle.personalMonth).toBeLessThanOrEqual(9);
    });
});

describe('Ki: kiTrigram + formatKiReport', () => {
    it('returns a trigram for each Ki number 1-9', () => {
        for (let n = 1; n <= 9; n++) {
            const t = kiTrigram(n);
            expect(t.number).toBe(n);
            expect(t.trigram).toMatch(/[☰☱☲☳☴☵☶☷☯]/);
        }
    });
    it('formats a multi-line report', () => {
        const ki = calculateKi(new Date(1986, 4, 1));
        const report = formatKiReport(ki);
        expect(report).toContain('# 9 Star Ki for 1986-05-01');
        expect(report).toContain('5.9.1');
        expect(report).toContain('Center');
    });
});

/* ── Hexagram ── */

describe('Hexagram: King Wen lookup integrity', () => {
    it('returns all 64 hexagrams by number', () => {
        for (let n = 1; n <= 64; n++) {
            const h = getHexagram(n);
            expect(h.number).toBe(n);
            expect(h.name.length).toBeGreaterThan(0);
            expect(h.judgment.length).toBeGreaterThan(0);
        }
    });

    it('every binary pattern maps to a unique hexagram (no collisions)', () => {
        const bindings = allHexagramBindings();
        expect(bindings.length).toBe(64);                          // 64 patterns
        const nums = new Set(bindings.map(b => b.number));
        expect(nums.size).toBe(64);                                // each unique
        // and every pattern is a valid 6-bit binary
        for (const b of bindings) expect(b.bits).toMatch(/^[01]{6}$/);
    });

    it('hexagramNumberFromBits round-trips known fixtures', () => {
        expect(hexagramNumberFromBits('111111')).toBe(1);   // Heaven/Heaven
        expect(hexagramNumberFromBits('000000')).toBe(2);   // Earth/Earth
        expect(hexagramNumberFromBits('111000')).toBe(11);  // Peace: Earth above, Heaven below
        expect(hexagramNumberFromBits('000111')).toBe(12);  // Standstill: Heaven above, Earth below
    });
});

describe('Hexagram: castLine', () => {
    it('returns one of 6,7,8,9 with correct yin/changing flags', () => {
        const result = castLine(() => 0.5);
        expect([6, 7, 8, 9]).toContain(result.value);
        if (result.value === 6 || result.value === 8) expect(result.yin).toBe(true);
        if (result.value === 7 || result.value === 9) expect(result.yin).toBe(false);
        if (result.value === 6 || result.value === 9) expect(result.changing).toBe(true);
        if (result.value === 7 || result.value === 8) expect(result.changing).toBe(false);
    });

    it('produces 6 with rng < 0.5 always (all tails → 2+2+2 = 6, changing yin)', () => {
        const result = castLine(() => 0.1);
        expect(result.value).toBe(6);
        expect(result.yin).toBe(true);
        expect(result.changing).toBe(true);
    });

    it('produces 9 with rng >= 0.5 always (all heads → 3+3+3 = 9, changing yang)', () => {
        const result = castLine(() => 0.9);
        expect(result.value).toBe(9);
        expect(result.yin).toBe(false);
        expect(result.changing).toBe(true);
    });
});

describe('Hexagram: castHexagram', () => {
    it('all-yin (rng 0.1) → Hexagram 2 (Earth) with relating Hexagram 1 (Heaven)', () => {
        const cast = castHexagram(() => 0.1);   // all 6s → all changing yin
        expect(cast.primary.number).toBe(2);
        expect(cast.primary.name).toBe('The Receptive');
        expect(cast.changingLines).toEqual([1, 2, 3, 4, 5, 6]);
        expect(cast.relating?.number).toBe(1);
        expect(cast.relating?.name).toBe('The Creative');
    });

    it('all-yang (rng 0.9) → Hexagram 1 (Heaven) with relating Hexagram 2 (Earth)', () => {
        const cast = castHexagram(() => 0.9);   // all 9s → all changing yang
        expect(cast.primary.number).toBe(1);
        expect(cast.relating?.number).toBe(2);
    });

    it('no changing lines → relating is null', () => {
        // Force stable yang (sum = 7): coin returns mix of 2s and 3s. Use a script:
        // 7 = either (2+2+3) or (2+3+2) or (3+2+2). We need *not all heads* and *not all tails*.
        let calls = 0;
        const rng = () => {
            calls++;
            // 18 coin tosses (6 lines x 3): alternate heads/tails so each line sums to 7 or 8
            return calls % 2 === 1 ? 0.9 : 0.1;
        };
        const cast = castHexagram(rng);
        expect(cast.changingLines).toEqual([]);
        expect(cast.relating).toBeNull();
    });
});

describe('Hexagram: renderHexagram + formatCast', () => {
    it('renders 6 lines top-to-bottom', () => {
        const cast = castHexagram(() => 0.9);
        const render = renderHexagram(cast.lines);
        expect(render.split('\n')).toHaveLength(6);
    });

    it('formatCast includes primary, judgment, changing-into section', () => {
        const cast = castHexagram(() => 0.1);
        const text = formatCast(cast);
        expect(text).toContain('Hexagram 2');
        expect(text).toContain('The Receptive');
        expect(text).toContain('Changing into 1');
        expect(text).toContain('The Creative');
    });
});

/* ── Day hexagram + manual hexagram + line query ── */

describe('manualHexagram', () => {
    it('returns the requested hexagram with no changing lines by default', () => {
        const h = manualHexagram(11);
        expect(h.primary.number).toBe(11);
        expect(h.primary.name).toBe('Peace');
        expect(h.changingLines).toEqual([]);
        expect(h.relating).toBeNull();
    });

    it('honors changing-line input and computes the relating hexagram', () => {
        const h = manualHexagram(1, [1]);   // Heaven with line 1 changing → Wind below Heaven = 44
        expect(h.primary.number).toBe(1);
        expect(h.changingLines).toEqual([1]);
        expect(h.relating?.number).toBe(44);
    });

    it('filters out-of-range line numbers', () => {
        const h = manualHexagram(2, [0, 7, 3]);
        expect(h.changingLines).toEqual([3]);
    });

    it('throws for invalid hexagram numbers', () => {
        expect(() => manualHexagram(0)).toThrow();
        expect(() => manualHexagram(65)).toThrow();
    });
});

describe('dayHexagram', () => {
    it('is deterministic for the same date+hour (plum-blossom)', () => {
        const d = new Date(2026, 4, 17, 22, 0);   // 2026-05-17 22:00
        const a = dayHexagram(d, 'plum-blossom');
        const b = dayHexagram(d, 'plum-blossom');
        expect(a.primary.number).toBe(b.primary.number);
        expect(a.changingLines).toEqual(b.changingLines);
    });

    it('plum-blossom yields exactly one changing line', () => {
        const d = new Date(2026, 4, 17, 22, 0);
        const h = dayHexagram(d, 'plum-blossom');
        expect(h.changingLines).toHaveLength(1);
        expect(h.relating).not.toBeNull();
    });

    it('ymd-hash yields no changing lines (stable across the day)', () => {
        const morning = new Date(2026, 4, 17, 6, 0);
        const night = new Date(2026, 4, 17, 23, 0);
        const a = dayHexagram(morning, 'ymd-hash');
        const b = dayHexagram(night, 'ymd-hash');
        expect(a.primary.number).toBe(b.primary.number);
        expect(a.changingLines).toEqual([]);
        expect(b.changingLines).toEqual([]);
    });

    it('returns a valid hexagram (1..64) for arbitrary dates', () => {
        for (const date of [
            new Date(1970, 0, 1, 0, 0),
            new Date(1986, 4, 1, 14, 35),
            new Date(2030, 11, 31, 23, 59),
        ]) {
            const h = dayHexagram(date);
            expect(h.primary.number).toBeGreaterThanOrEqual(1);
            expect(h.primary.number).toBeLessThanOrEqual(64);
        }
    });
});

describe('Plum Blossom arithmetic', () => {
    it("reproduces Shao Yong's plum-blossom example (Revolution → Influence, line 1)", () => {
        // Chen year (5), 12th month, 17th day, Shen hour (9):
        // 34 mod 8 = 2 Lake above, 43 mod 8 = 3 Fire below, 43 mod 6 = 1.
        const cast = plumBlossomFromNumbers(5, 12, 17, 9);
        expect(cast.primary.number).toBe(49);
        expect(cast.primary.upper).toBe('Lake');
        expect(cast.primary.lower).toBe('Fire');
        expect(cast.changingLines).toEqual([1]);
        expect(cast.relating?.number).toBe(31);
    });

    it('treats a remainder of 0 as 8 (Earth) and as line 6', () => {
        // 1 + 1 + 6 = 8 → Earth above; + 4 = 12 → 12 mod 8 = 4 Thunder below; 12 mod 6 = 0 → line 6
        const cast = plumBlossomFromNumbers(1, 1, 6, 4);
        expect(cast.primary.upper).toBe('Earth');
        expect(cast.primary.lower).toBe('Thunder');
        expect(cast.changingLines).toEqual([6]);
    });

    it('numbers the double-hours from Zi (23:00) = 1', () => {
        expect(hourBranchNumber(23)).toBe(1);
        expect(hourBranchNumber(0)).toBe(1);
        expect(hourBranchNumber(1)).toBe(2);
        expect(hourBranchNumber(12)).toBe(7);   // Wu, noon
        expect(hourBranchNumber(16)).toBe(9);   // Shen
        expect(hourBranchNumber(22)).toBe(12);  // Hai
    });

    it('numbers the year branches from Zi = 1', () => {
        expect(yearBranchNumber(2020)).toBe(1);   // Zi (Rat)
        expect(yearBranchNumber(2024)).toBe(5);   // Chen (Dragon)
        expect(yearBranchNumber(2026)).toBe(7);   // Wu (Horse)
        expect(yearBranchNumber(2031)).toBe(12);  // Hai (Pig)
    });

    it('uses the lunar date, not the Gregorian one', () => {
        // 2026-02-17 is lunar New Year: 1st month, 1st day, Wu year
        const n = plumBlossomNumbers(new Date(2026, 1, 17, 12, 0));
        expect(n).toEqual({ yearBranch: 7, lunarMonth: 1, lunarDay: 1, hourBranch: 7, lunar: true });
        // The day before still belongs to the Si (Snake) year, 12th month
        const eve = plumBlossomNumbers(new Date(2026, 1, 16, 12, 0));
        expect(eve.yearBranch).toBe(6);
        expect(eve.lunarMonth).toBe(12);
    });
});

describe('dayHexagram: ymd-hash coverage', () => {
    it('reaches all 64 hexagrams, roughly evenly', () => {
        const counts = new Map<number, number>();
        const d = new Date(2000, 0, 1, 12, 0);
        let days = 0;
        while (d.getFullYear() < 2040) {
            const n = dayHexagram(d, 'ymd-hash').primary.number;
            counts.set(n, (counts.get(n) ?? 0) + 1);
            d.setDate(d.getDate() + 1);
            days++;
        }
        expect(counts.size).toBe(64);
        const expected = days / 64;
        for (const c of counts.values()) {
            expect(c).toBeGreaterThan(expected * 0.6);
            expect(c).toBeLessThan(expected * 1.4);
        }
    });

    it('does not tie the lower trigram to the upper one', () => {
        const lowersByUpper = new Map<string, Set<string>>();
        const d = new Date(2026, 0, 1, 12, 0);
        for (let i = 0; i < 730; i++) {
            const h = dayHexagram(d, 'ymd-hash').primary;
            if (!lowersByUpper.has(h.upper)) lowersByUpper.set(h.upper, new Set());
            lowersByUpper.get(h.upper)!.add(h.lower);
            d.setDate(d.getDate() + 1);
        }
        for (const lowers of lowersByUpper.values()) expect(lowers.size).toBe(8);
    });
});

describe('hexagramLineQuery', () => {
    it('builds a hexagram-only query when no line specified', () => {
        const q = hexagramLineQuery(17, 'Following');
        expect(q).toContain('Hexagram 17');
        expect(q).toContain('Following');
        expect(q).not.toContain('Line-');
    });
    it('adds a line-N clause when a line is specified', () => {
        const q = hexagramLineQuery(17, 'Following', 3);
        expect(q).toContain('Hexagram 17');
        expect(q).toContain('Line-3');
        expect(q).toContain('Line 3');
    });
});
