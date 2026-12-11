/* Pure helpers — no Obsidian imports, no I/O. Everything here is
 * directly exercised by the test suite. */

import {
    ASPECTS, AspectName, ASPECT_SYMBOLS,
    DEFAULT_SETTINGS, MOON_PHASE_EMOJI, MoonPluginSettings,
    NatalTransit, PlanetName, PLANET_GLYPHS, PLANETS, SkyAspect,
    EclipseEvent, GenerateChartBody, VocPeriod,
} from './types';

/* ── Server URL normalization ── */

export function normalizeBaseUrl(url: string): string {
    return (url || '').trim().replace(/\/+$/, '');
}

export function joinUrl(base: string, path: string): string {
    const b = normalizeBaseUrl(base);
    const p = '/' + (path || '').replace(/^\/+/, '');
    return b + p;
}

/* ── Settings migration: v1 flat enableX fields → v2 nested maps ── */

export function migrateSettings(raw: any): MoonPluginSettings {
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };

    // v2-ish: already has the new shape — merge over defaults
    const looksV2 = raw.planets || raw.aspects || raw.selectedChart !== undefined || raw.defaultChart !== undefined;
    if (looksV2) {
        // v1.2 → v1.3: selectedChart → defaultChart, seed trackedCharts
        let defaultChart = raw.defaultChart ?? raw.selectedChart ?? DEFAULT_SETTINGS.defaultChart;
        let trackedCharts = Array.isArray(raw.trackedCharts) ? raw.trackedCharts.slice() : [];
        if (defaultChart && !trackedCharts.includes(defaultChart)) trackedCharts.unshift(defaultChart);
        return {
            ...DEFAULT_SETTINGS,
            ...raw,
            defaultChart,
            trackedCharts,
            planets: { ...DEFAULT_SETTINGS.planets, ...(raw.planets || {}) },
            aspects: { ...DEFAULT_SETTINGS.aspects, ...(raw.aspects || {}) },
            techniques: { ...DEFAULT_SETTINGS.techniques, ...(raw.techniques || {}) },
            knowledge: { ...DEFAULT_SETTINGS.knowledge, ...(raw.knowledge || {}) },
            llm: migrateLlmSettings(raw.llm),
            // v1.4 → v1.5: hexagramSource is no longer configurable (hardcoded
            // to the Gnostic Book of Changes via HEXAGRAM_SOURCE constant);
            // the old raw.oracle.hexagramSource and raw.knowledge.hexagramSource
            // fields are silently dropped during migration.
            oracle: {
                ...DEFAULT_SETTINGS.oracle,
                ...(raw.oracle || {}),
            },
            sidebar: {
                ...DEFAULT_SETTINGS.sidebar,
                ...(raw.sidebar || {}),
                hiddenSections: Array.isArray(raw.sidebar?.hiddenSections)
                    ? raw.sidebar.hiddenSections.slice()
                    : [],
            },
        };
    }

    // v1 → v2 migration
    const planetMap: Record<string, PlanetName> = {
        enableSun: 'Sun', enableMoon: 'Moon', enableMercury: 'Mercury', enableVenus: 'Venus',
        enableMars: 'Mars', enableJupiter: 'Jupiter', enableSaturn: 'Saturn',
        enableUranus: 'Uranus', enableNeptune: 'Neptune', enablePluto: 'Pluto',
    };
    const aspectMap: Record<string, AspectName> = {
        enableConjunction: 'Conjunction', enableOpposition: 'Opposition',
        enableTrine: 'Trine', enableSquare: 'Square', enableSextile: 'Sextile',
        enableQuincunx: 'Quincunx', enableSemiSextile: 'Semi-sextile',
        enableSemiSquare: 'Semi-square', enableSesquiquadrate: 'Sesquiquadrate',
        enableQuintile: 'Quintile',
    };

    const planets = { ...DEFAULT_SETTINGS.planets };
    for (const [k, v] of Object.entries(planetMap)) {
        if (typeof raw[k] === 'boolean') planets[v] = raw[k];
    }
    const aspects = { ...DEFAULT_SETTINGS.aspects };
    for (const [k, v] of Object.entries(aspectMap)) {
        if (typeof raw[k] === 'boolean') aspects[v] = raw[k];
    }

    return {
        ...DEFAULT_SETTINGS,
        serverUrl: typeof raw.serverUrl === 'string' ? raw.serverUrl : DEFAULT_SETTINGS.serverUrl,
        planets,
        aspects,
    };
}

/* ── LLM settings migration: v1.4 flat fields → v1.5 per-provider map ── */

function migrateLlmSettings(raw: any) {
    const defaults = DEFAULT_SETTINGS.llm;
    if (!raw || typeof raw !== 'object') return { ...defaults, providers: { ...defaults.providers } };

    // Already v1.5: just merge providers map over defaults.
    if (raw.providers && typeof raw.providers === 'object') {
        const merged: any = { ...defaults.providers };
        for (const [id, creds] of Object.entries(raw.providers)) {
            merged[id] = { ...(defaults.providers as any)[id], ...(creds as any) };
        }
        return { ...defaults, ...raw, providers: merged };
    }

    // v1.4: flat openaiBaseUrl/openaiApiKey/anthropicBaseUrl/anthropicApiKey/ollamaBaseUrl/model fields
    const model = raw.model || '';
    const providers: any = { ...defaults.providers };
    if (raw.openaiBaseUrl || raw.openaiApiKey) {
        providers.openai = {
            apiKey: raw.openaiApiKey || '',
            baseUrl: raw.openaiBaseUrl || defaults.providers.openai!.baseUrl,
            model: raw.provider === 'openai' ? model : defaults.providers.openai!.model,
        };
    }
    if (raw.anthropicBaseUrl || raw.anthropicApiKey) {
        providers.anthropic = {
            apiKey: raw.anthropicApiKey || '',
            baseUrl: raw.anthropicBaseUrl || defaults.providers.anthropic!.baseUrl,
            model: raw.provider === 'anthropic' ? model : defaults.providers.anthropic!.model,
        };
    }
    if (raw.ollamaBaseUrl) {
        providers.ollama = {
            apiKey: '',
            baseUrl: raw.ollamaBaseUrl,
            model: raw.provider === 'ollama' ? model : defaults.providers.ollama!.model,
        };
    }
    return {
        ...defaults,
        provider: raw.provider || defaults.provider,
        providers,
        maxTokens: raw.maxTokens ?? defaults.maxTokens,
        temperature: raw.temperature ?? defaults.temperature,
        memoryFolder: raw.memoryFolder ?? defaults.memoryFolder,
        knowledgeLimit: raw.knowledgeLimit ?? defaults.knowledgeLimit,
    };
}

/* ── Aspect / planet filters ── */

export function enabledPlanetNames(settings: MoonPluginSettings): PlanetName[] {
    return PLANETS.filter(p => settings.planets[p]);
}

export function enabledAspectNames(settings: MoonPluginSettings): AspectName[] {
    return ASPECTS.filter(a => settings.aspects[a]);
}

export function filterSkyAspects(aspects: SkyAspect[], settings: MoonPluginSettings): SkyAspect[] {
    const enabledPlanets = new Set<string>(enabledPlanetNames(settings));
    const enabledAspects = new Set<string>(enabledAspectNames(settings));
    return aspects.filter(a =>
        enabledPlanets.has(a.planet1) &&
        enabledPlanets.has(a.planet2) &&
        enabledAspects.has(a.aspectName));
}

/* ── Natal transit normalization: lowercase → capitalized AspectName ── */

const NATAL_ASPECT_MAP: Record<string, AspectName> = {
    'conjunction': 'Conjunction',
    'opposition': 'Opposition',
    'trine': 'Trine',
    'square': 'Square',
    'sextile': 'Sextile',
    'quincunx': 'Quincunx',
    'semi-sextile': 'Semi-sextile',
    'semisextile': 'Semi-sextile',
    'semi-square': 'Semi-square',
    'semisquare': 'Semi-square',
    'sesquiquadrate': 'Sesquiquadrate',
    'quintile': 'Quintile',
};

export function natalAspectName(raw: string): AspectName | null {
    if (!raw) return null;
    return NATAL_ASPECT_MAP[raw.toLowerCase()] ?? null;
}

export function natalTransitToSkyAspect(t: NatalTransit): SkyAspect | null {
    const aspectName = natalAspectName(t.aspect);
    if (!aspectName) return null;
    const natalLabel = t.natal.planet ?? t.natal.point ?? 'Natal';
    return {
        planet1: t.transit.planet,
        planet2: natalLabel,
        aspectName,
        aspectSymbol: t.symbol || ASPECT_SYMBOLS[aspectName],
        exactAngle: '',
        orb: t.orb,
        planet1Sign: t.transit.sign,
        planet2Sign: t.natal.sign,
        planet1Retrograde: !!t.transit.isRetrograde,
        planet2Retrograde: false,
    };
}

export function filterNatalTransits(transits: NatalTransit[], settings: MoonPluginSettings): SkyAspect[] {
    const enabledPlanets = new Set<string>(enabledPlanetNames(settings));
    const enabledAspects = new Set<AspectName>(enabledAspectNames(settings));
    const out: SkyAspect[] = [];
    for (const t of transits) {
        if (!enabledPlanets.has(t.transit.planet)) continue;
        const mapped = natalTransitToSkyAspect(t);
        if (!mapped) continue;
        if (!enabledAspects.has(mapped.aspectName as AspectName)) continue;
        out.push(mapped);
    }
    return out;
}

/* ── /transits/:name/now query string builder ── */

export function natalTransitQuery(settings: MoonPluginSettings): string {
    const params = new URLSearchParams();
    if (settings.majorOnly) params.set('major', 'true');
    if (Number.isFinite(settings.natalOrb)) params.set('orb', String(settings.natalOrb));
    const qs = params.toString();
    return qs ? `?${qs}` : '';
}

/* ── /cycle/:planet query string builder ── */

export interface CycleQuery {
    planet: string;
    start: string;
    end: string;
    interval?: 'hourly' | '6h' | 'daily' | 'weekly';
    natalCharts?: string[];
    natalPoints?: string[];
    aspects?: string[];
    orb?: number;
}

export function buildCycleQuery(opts: CycleQuery): { planet: string; query: string } {
    if (!opts.planet) throw new Error('planet is required');
    if (!opts.start || !opts.end) throw new Error('start and end are required');
    const params = new URLSearchParams();
    params.set('start', opts.start);
    params.set('end', opts.end);
    if (opts.interval) params.set('interval', opts.interval);
    if (Number.isFinite(opts.orb)) params.set('orb', String(opts.orb));
    if (opts.natalPoints && opts.natalPoints.length) {
        params.set('natalPoints', opts.natalPoints.join(','));
    }
    if (opts.aspects && opts.aspects.length) {
        params.set('aspects', opts.aspects.join(','));
    }
    for (const chart of opts.natalCharts ?? []) {
        if (chart) params.append('natalChart', chart);
    }
    return { planet: opts.planet.toLowerCase(), query: params.toString() };
}

/* ── /generate-chart body from form values ── */

export function buildGenerateChartBody(input: {
    name: string;
    date: string;        // YYYY-MM-DD
    time: string;        // HH:mm
    latitude: number;
    longitude: number;
    timezone: string;
    save?: boolean;
}): GenerateChartBody {
    if (!input.name) throw new Error('Chart name is required');
    if (!input.date) throw new Error('Birth date is required');
    if (!input.time) throw new Error('Birth time is required');
    const [y, m, d] = input.date.split('-').map(Number);
    const [hh, mm] = input.time.split(':').map(Number);
    if (![y, m, d, hh, mm].every(Number.isFinite)) {
        throw new Error('Invalid date or time');
    }
    return {
        name: input.name,
        year: y,
        month: m,
        day: d,
        hour: hh,
        minute: mm,
        latitude: input.latitude,
        longitude: input.longitude,
        timezone: input.timezone,
        save: input.save !== false,
    };
}

/* ── Formatting helpers (used by both the plugin and tests) ── */

export function moonPhaseEmoji(phase: string): string {
    return MOON_PHASE_EMOJI[phase] ?? '🌙';
}

export function planetGlyph(name: string): string {
    return PLANET_GLYPHS[name] ?? '★';
}

export function formatPlanetLine(p: { name: string; sign: string; degreeInSign: string; isRetrograde: boolean }): string {
    const retro = p.isRetrograde ? ' ℞' : '';
    return `${planetGlyph(p.name)} ${p.sign} ${p.degreeInSign}˚${retro}`;
}

export function formatSkyAspectLine(a: SkyAspect): string {
    const g1 = planetGlyph(a.planet1);
    const g2 = planetGlyph(a.planet2);
    const r1 = a.planet1Retrograde ? ' ℞' : '';
    const r2 = a.planet2Retrograde ? ' ℞' : '';
    return `${g1}${r1} ${a.aspectSymbol} ${g2}${r2}`;
}

/* ── Zodiac positions ── */

export const SIGN_NAMES = [
    'Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo',
    'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces',
] as const;

export const SIGN_GLYPHS: Record<string, string> = {
    Aries: '♈', Taurus: '♉', Gemini: '♊', Cancer: '♋', Leo: '♌', Virgo: '♍',
    Libra: '♎', Scorpio: '♏', Sagittarius: '♐', Capricorn: '♑', Aquarius: '♒', Pisces: '♓',
};

/* The text-presentation selector stops platforms from drawing zodiac signs as
 * colour emoji, so they take the theme's text colour like the planet glyphs. */
export function signGlyph(sign: string): string {
    const g = SIGN_GLYPHS[sign];
    return g ? g + '\uFE0E' : '';
}

/* "Sagittarius", "19.11" → 259.11. Null when the sign isn't recognised. */
export function longitudeFromSign(sign: string, degreeInSign: string | number): number | null {
    const idx = SIGN_NAMES.indexOf(sign as typeof SIGN_NAMES[number]);
    const deg = typeof degreeInSign === 'number' ? degreeInSign : parseFloat(degreeInSign);
    if (idx < 0 || !Number.isFinite(deg)) return null;
    return idx * 30 + deg;
}

/* ── Event times ── */

/* An ISO instant in the reader's own zone: "Sat, Dec 12, 11:05 AM". */
export function formatLocalTime(iso: string, opts?: { locale?: string; timeZone?: string }): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(opts?.locale, {
        weekday: 'short', month: 'short', day: 'numeric',
        hour: 'numeric', minute: '2-digit',
        timeZone: opts?.timeZone,
    });
}

/* Prefer the exact instant shown in local time; otherwise the server's own
 * wall-clock string, labelled with the zone that endpoint used to report in. */
export function eventTimeLabel(
    e: { utc?: string; date?: string },
    legacyZone: string,
    opts?: { locale?: string; timeZone?: string },
): string {
    if (e.utc) return formatLocalTime(e.utc, opts);
    return e.date ? `${e.date} ${legacyZone}` : '';
}

/* "in 3h 20m" / "in 2d 4h" for a future instant; "" once it has passed. */
export function timeUntil(targetMs: number, nowMs: number): string {
    const mins = Math.round((targetMs - nowMs) / 60000);
    if (!Number.isFinite(mins) || mins <= 0) return '';
    if (mins < 60) return `in ${mins}m`;
    const hours = Math.floor(mins / 60);
    if (hours < 48) return `in ${hours}h ${mins % 60}m`;
    return `in ${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/* Where the Moon stands relative to the void-of-course periods the server
 * returned. `unknown` when the server didn't send exact instants. */
export type VocStatus =
    | { state: 'void'; period: VocPeriod; endsMs: number }
    | { state: 'next'; period: VocPeriod; startsMs: number }
    | { state: 'none' }
    | { state: 'unknown' };

export function vocStatus(periods: VocPeriod[], nowMs: number): VocStatus {
    if (periods.length === 0) return { state: 'none' };
    if (periods.some(p => !p.startUtc || !p.endUtc)) return { state: 'unknown' };
    const timed = periods
        .map(p => ({ p, start: Date.parse(p.startUtc!), end: Date.parse(p.endUtc!) }))
        .filter(x => Number.isFinite(x.start) && Number.isFinite(x.end))
        .sort((a, b) => a.start - b.start);
    const current = timed.find(x => x.start <= nowMs && nowMs < x.end);
    if (current) return { state: 'void', period: current.p, endsMs: current.end };
    const next = timed.find(x => x.start > nowMs);
    if (next) return { state: 'next', period: next.p, startsMs: next.start };
    return { state: 'none' };
}

/* Keep only events still ahead of `nowMs`, soonest first. Events without an
 * exact instant can't be placed, so they are kept, after the timed ones. */
export function upcomingEvents<T extends { utc?: string }>(events: T[], nowMs: number): T[] {
    const timed = events
        .filter(e => e.utc && Number.isFinite(Date.parse(e.utc)))
        .filter(e => Date.parse(e.utc!) >= nowMs)
        .sort((a, b) => Date.parse(a.utc!) - Date.parse(b.utc!));
    const untimed = events.filter(e => !e.utc);
    return [...timed, ...untimed];
}

/* Eclipse time for display: the exact instant in local time when the server
 * sends one; otherwise its wall-clock time, which is US Eastern. */
export function eclipseTimeLabel(e: EclipseEvent, opts?: { locale?: string; timeZone?: string }): string {
    if (e.utc) return formatLocalTime(e.utc, opts);
    return e.time ? `${e.date} ${e.time} ET` : e.date;
}
