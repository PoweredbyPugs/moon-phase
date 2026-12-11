/* Sky sidebar — a live panel of what the other commands only insert as text:
 * the Moon (phase, sign, void-of-course), planet positions, aspects, transits
 * to the default chart, what's coming up, the day's Ki and the Plum Blossom
 * hexagram of the hour.
 *
 * The view owns no astrology: it renders one SkySnapshot, which the plugin
 * assembles in getSkySnapshot(). Sections fail independently. */

import {
    Editor, ItemView, MarkdownView, Menu, Notice, WorkspaceLeaf, setIcon,
} from 'obsidian';

import type MoonPlugin from '../main';
import {
    ASPECT_SYMBOLS, AspectName, EclipseEvent, IngressEvent, MajorPhase, MoonData, NatalTransit,
    PlanetName, PlanetPosition, SKY_SECTIONS, SkyAspect, SkySectionId, StationEvent, VocPeriod,
} from './types';
import {
    eclipseTimeLabel, eventTimeLabel, formatLocalTime, formatPlanetLine, formatSkyAspectLine, moonPhaseEmoji,
    natalAspectName, planetGlyph, signGlyph, timeUntil, upcomingEvents, vocStatus,
} from './pure';
import { formatKiReport, KiResult } from './techniques/ki';
import { formatCast, HexagramCast, HexagramLine } from './techniques/hexagram';

export const SKY_VIEW_TYPE = 'obsidian-moon-sky';

export interface SkySnapshot {
    fetchedAt: number;
    chartName: string;
    moon?: MoonData;
    nextPhase?: MajorPhase;
    voc?: VocPeriod[];
    planets?: PlanetPosition[];
    aspects?: SkyAspect[];
    transits?: NatalTransit[];
    stations?: StationEvent[];
    ingresses?: IngressEvent[];
    eclipses?: EclipseEvent[];
    ki?: KiResult;
    hexagram?: HexagramCast;
    /* part name → why it could not be fetched */
    errors: Record<string, string>;
}

const MAX_ASPECT_ROWS = 12;
const MAX_TRANSIT_ROWS = 12;
const MAX_UPCOMING_ROWS = 14;
const REFRESH_CHOICES = [0, 1, 5, 15, 60];

interface UpcomingRow {
    utc?: string;
    when: string;
    glyph: string;
    text: string;
    detail: string;
}

export class MoonSkyView extends ItemView {
    private plugin: MoonPlugin;
    private snap: SkySnapshot | null = null;
    private loading = false;
    private timer: number | null = null;
    private timerMinutes = -1;

    constructor(leaf: WorkspaceLeaf, plugin: MoonPlugin) {
        super(leaf);
        this.plugin = plugin;
    }

    getViewType(): string { return SKY_VIEW_TYPE; }
    getDisplayText(): string { return 'Sky'; }
    getIcon(): string { return 'moon'; }

    async onOpen(): Promise<void> {
        this.contentEl.addClass('moon-sky');
        this.render();
        await this.refresh();
    }

    async onClose(): Promise<void> {
        this.clearTimer();
    }

    /** Fetch a new snapshot and redraw. The previous snapshot stays on screen
     * while the new one loads. */
    async refresh(): Promise<void> {
        this.armTimer();
        if (this.loading) return;
        this.loading = true;
        this.render();
        try {
            this.snap = await this.plugin.getSkySnapshot();
        } catch (err: any) {
            this.snap = {
                fetchedAt: Date.now(),
                chartName: this.plugin.settings.defaultChart,
                errors: { planets: err?.message ?? String(err) },
            };
        } finally {
            this.loading = false;
            this.render();
        }
    }

    /* ── Auto-refresh ── */

    private clearTimer(): void {
        if (this.timer !== null) window.clearInterval(this.timer);
        this.timer = null;
        this.timerMinutes = -1;
    }

    private armTimer(): void {
        const minutes = Math.max(0, this.plugin.settings.sidebar.refreshMinutes || 0);
        if (minutes === this.timerMinutes) return;
        this.clearTimer();
        this.timerMinutes = minutes;
        if (minutes === 0) return;
        this.timer = window.setInterval(() => { void this.refresh(); }, minutes * 60000);
        this.registerInterval(this.timer);
    }

    /* ── Rendering ── */

    private isHidden(id: SkySectionId): boolean {
        return this.plugin.settings.sidebar.hiddenSections.includes(id);
    }

    private render(): void {
        const root = this.contentEl;
        root.empty();
        this.renderHeader(root);

        const snap = this.snap;
        if (!snap) {
            root.createDiv({ cls: 'moon-sky-empty', text: 'Reading the sky…' });
            return;
        }

        // Nothing at all came back: the server is unreachable, say so once.
        if (!snap.planets && !snap.moon && Object.keys(snap.errors).length > 0) {
            const box = root.createDiv({ cls: 'moon-sky-error' });
            box.createDiv({
                cls: 'moon-sky-error-title',
                text: `Can't reach Sweph-server at ${this.plugin.settings.serverUrl}`,
            });
            box.createDiv({ cls: 'moon-sky-error-detail', text: Object.values(snap.errors)[0] });
            box.createDiv({
                cls: 'moon-sky-error-detail',
                text: 'Check that it is running and that the Server URL in Obsidian Moon settings is right.',
            });
            const retry = box.createEl('button', { text: 'Try again' });
            retry.addEventListener('click', () => { void this.refresh(); });
            // Ki and the hexagram need no server — still show them.
            this.renderKi(root, snap);
            this.renderHexagram(root, snap);
            return;
        }

        this.renderMoon(root, snap);
        this.renderPlanets(root, snap);
        this.renderAspects(root, snap);
        this.renderTransits(root, snap);
        this.renderUpcoming(root, snap);
        this.renderKi(root, snap);
        this.renderHexagram(root, snap);

        if (SKY_SECTIONS.every(s => this.isHidden(s.id))) {
            root.createDiv({
                cls: 'moon-sky-empty',
                text: 'Every section is hidden. Use the sliders button above to bring some back.',
            });
        }
    }

    private renderHeader(root: HTMLElement): void {
        const head = root.createDiv({ cls: 'moon-sky-head' });
        const titles = head.createDiv({ cls: 'moon-sky-head-text' });
        titles.createDiv({ cls: 'moon-sky-title', text: 'Sky now' });
        titles.createDiv({
            cls: 'moon-sky-updated',
            text: this.snap
                ? `Updated ${formatLocalTime(new Date(this.snap.fetchedAt).toISOString())}`
                : 'Loading…',
        });

        const actions = head.createDiv({ cls: 'moon-sky-actions' });
        const refreshBtn = actions.createEl('button', {
            cls: 'clickable-icon moon-sky-icon-btn' + (this.loading ? ' is-loading' : ''),
            attr: { 'aria-label': this.loading ? 'Refreshing…' : 'Refresh' },
        });
        setIcon(refreshBtn, 'refresh-cw');
        refreshBtn.addEventListener('click', () => { void this.refresh(); });

        const menuBtn = actions.createEl('button', {
            cls: 'clickable-icon moon-sky-icon-btn',
            attr: { 'aria-label': 'Sections and refresh' },
        });
        setIcon(menuBtn, 'sliders-horizontal');
        menuBtn.addEventListener('click', evt => this.openMenu(evt));
    }

    private openMenu(evt: MouseEvent): void {
        const menu = new Menu();
        const sidebar = this.plugin.settings.sidebar;
        for (const section of SKY_SECTIONS) {
            const hidden = sidebar.hiddenSections.includes(section.id);
            menu.addItem(item => item
                .setTitle(section.label)
                .setChecked(!hidden)
                .onClick(async () => {
                    sidebar.hiddenSections = hidden
                        ? sidebar.hiddenSections.filter(id => id !== section.id)
                        : [...sidebar.hiddenSections, section.id];
                    await this.plugin.saveSettings();   // re-fetches every open sidebar
                }));
        }
        menu.addSeparator();
        for (const minutes of REFRESH_CHOICES) {
            menu.addItem(item => item
                .setTitle(minutes === 0 ? 'Refresh by hand only' : `Refresh every ${minutes} min`)
                .setChecked(sidebar.refreshMinutes === minutes)
                .onClick(async () => {
                    sidebar.refreshMinutes = minutes;
                    await this.plugin.saveSettings();
                }));
        }
        menu.showAtMouseEvent(evt);
    }

    /** A titled section with an "insert at cursor" button. Returns its body. */
    private section(root: HTMLElement, id: SkySectionId, title: string, insertText?: () => string): HTMLElement {
        const wrap = root.createDiv({ cls: `moon-sky-section moon-sky-section-${id}` });
        const head = wrap.createDiv({ cls: 'moon-sky-section-head' });
        head.createDiv({ cls: 'moon-sky-section-title', text: title });
        if (insertText) {
            const btn = head.createEl('button', {
                cls: 'clickable-icon moon-sky-icon-btn moon-sky-insert',
                attr: { 'aria-label': 'Insert into note' },
            });
            setIcon(btn, 'corner-down-left');
            btn.addEventListener('click', () => { void this.insert(insertText()); });
        }
        return wrap.createDiv({ cls: 'moon-sky-section-body' });
    }

    private note(parent: HTMLElement, text: string, cls = 'moon-sky-note'): void {
        parent.createDiv({ cls, text });
    }

    /* ── Moon ── */

    private renderMoon(root: HTMLElement, snap: SkySnapshot): void {
        if (this.isHidden('moon')) return;
        const moon = snap.moon;
        const body = this.section(root, 'moon', 'Moon', moon
            ? () => `${moonPhaseEmoji(moon.moonPhase)} ${moon.moonSign} ${moon.degreeInSign}˚`
            : undefined);
        if (!moon) {
            this.note(body, `Moon unavailable: ${snap.errors.moon ?? 'no data'}`, 'moon-sky-note moon-sky-note-warn');
            return;
        }

        const hero = body.createDiv({ cls: 'moon-sky-moon' });
        hero.createDiv({ cls: 'moon-sky-moon-emoji', text: moonPhaseEmoji(moon.moonPhase) });
        const info = hero.createDiv({ cls: 'moon-sky-moon-info' });
        info.createDiv({ cls: 'moon-sky-moon-phase', text: moon.moonPhase });
        const pos = info.createDiv({ cls: 'moon-sky-moon-pos' });
        pos.createSpan({ cls: 'moon-sky-glyph', text: signGlyph(moon.moonSign) });
        pos.createSpan({ text: ` ${moon.moonSign} ${moon.degreeInSign}°` });
        const age = parseFloat(moon.moonAge ?? '');
        if (Number.isFinite(age)) {
            info.createDiv({ cls: 'moon-sky-sub', text: `${age.toFixed(1)} days since new` });
        }

        this.renderVoc(body, snap);

        if (snap.nextPhase) {
            const p = snap.nextPhase;
            const row = body.createDiv({ cls: 'moon-sky-next-phase' });
            row.createSpan({ cls: 'moon-sky-next-phase-emoji', text: moonPhaseEmoji(p.moonPhase) });
            const text = row.createDiv();
            text.createDiv({ text: `${p.moonPhase} in ${p.moonSign}` });
            const until = p.utc ? timeUntil(Date.parse(p.utc), snap.fetchedAt) : '';
            text.createDiv({
                cls: 'moon-sky-sub',
                text: [eventTimeLabel(p, 'ET'), until].filter(Boolean).join(' · '),
            });
        }
    }

    private renderVoc(body: HTMLElement, snap: SkySnapshot): void {
        if (!snap.voc) {
            if (snap.errors.voc) this.note(body, `Void of course unavailable: ${snap.errors.voc}`, 'moon-sky-note moon-sky-note-warn');
            return;
        }
        const status = vocStatus(snap.voc, snap.fetchedAt);
        if (status.state === 'unknown') {
            this.note(body, 'Void-of-course times need the updated Sweph-server; this one reports them unreliably.',
                'moon-sky-note moon-sky-note-warn');
            return;
        }
        if (status.state === 'none') return;

        const p = status.period;
        const box = body.createDiv({ cls: 'moon-sky-voc' + (status.state === 'void' ? ' is-void' : '') });
        if (status.state === 'void') {
            box.createDiv({ cls: 'moon-sky-voc-title', text: 'Void of course' });
            box.createDiv({
                text: `until ${formatLocalTime(p.endUtc!)}` +
                    (p.newSign ? `, when it enters ${p.newSign}` : ''),
            });
            box.createDiv({
                cls: 'moon-sky-sub',
                text: [timeUntil(status.endsMs, snap.fetchedAt), `last aspect: ${p.lastAspect.replace(/^Moon /, '')}`]
                    .filter(Boolean).join(' · '),
            });
        } else {
            box.createDiv({ cls: 'moon-sky-voc-title', text: 'Next void of course' });
            box.createDiv({ text: `${formatLocalTime(p.startUtc!)} → ${formatLocalTime(p.endUtc!)}` });
            box.createDiv({
                cls: 'moon-sky-sub',
                text: [timeUntil(status.startsMs, snap.fetchedAt), `lasts ${p.duration}`].filter(Boolean).join(' · '),
            });
        }
    }

    /* ── Planets ── */

    private renderPlanets(root: HTMLElement, snap: SkySnapshot): void {
        if (this.isHidden('planets')) return;
        const planets = (snap.planets ?? [])
            .filter(p => this.plugin.settings.planets[p.name as PlanetName]);
        const body = this.section(root, 'planets', 'Planets', planets.length
            ? () => planets.map(formatPlanetLine).join('\n')
            : undefined);
        if (!snap.planets) {
            this.note(body, `Planets unavailable: ${snap.errors.planets ?? 'no data'}`, 'moon-sky-note moon-sky-note-warn');
            return;
        }
        if (planets.length === 0) {
            this.note(body, 'No planets are switched on in settings.');
            return;
        }
        const grid = body.createDiv({ cls: 'moon-sky-planets' });
        for (const p of planets) {
            const row = grid.createDiv({ cls: 'moon-sky-planet' + (p.isRetrograde ? ' is-retro' : '') });
            row.createSpan({ cls: 'moon-sky-glyph', text: planetGlyph(p.name) });
            row.createSpan({ cls: 'moon-sky-planet-name', text: p.name });
            row.createSpan({ cls: 'moon-sky-glyph', text: signGlyph(p.sign), attr: { 'aria-hidden': 'true' } });
            row.createSpan({ cls: 'moon-sky-planet-sign', text: p.sign });
            row.createSpan({ cls: 'moon-sky-num', text: `${p.degreeInSign}°` });
            row.createSpan({
                cls: 'moon-sky-retro',
                text: p.isRetrograde ? '℞' : '',
                attr: p.isRetrograde ? { 'aria-label': 'retrograde' } : {},
            });
        }
    }

    /* ── Aspects in the sky ── */

    private renderAspects(root: HTMLElement, snap: SkySnapshot): void {
        if (this.isHidden('aspects')) return;
        const all = [...(snap.aspects ?? [])].sort((a, b) => parseFloat(a.orb) - parseFloat(b.orb));
        const shown = all.slice(0, MAX_ASPECT_ROWS);
        const body = this.section(root, 'aspects', 'Aspects in the sky', shown.length
            ? () => shown.map(formatSkyAspectLine).join('\n')
            : undefined);
        if (!snap.aspects) {
            this.note(body, `Aspects unavailable: ${snap.errors.aspects ?? 'no data'}`, 'moon-sky-note moon-sky-note-warn');
            return;
        }
        if (shown.length === 0) {
            this.note(body, 'No aspects among the planets and aspect types switched on in settings.');
            return;
        }
        const list = body.createDiv({ cls: 'moon-sky-aspects' });
        for (const a of shown) {
            this.aspectRow(list, a.planet1, a.aspectSymbol, a.planet2,
                `${a.planet1} ${a.aspectName.toLowerCase()} ${a.planet2}`, a.orb, '');
        }
        if (all.length > shown.length) this.note(body, `Tightest ${shown.length} of ${all.length}.`);
    }

    private aspectRow(list: HTMLElement, p1: string, symbol: string, p2: string, label: string, orb: string, tag: string): void {
        const row = list.createDiv({ cls: 'moon-sky-aspect' });
        const glyphs = row.createSpan({ cls: 'moon-sky-aspect-glyphs', attr: { 'aria-hidden': 'true' } });
        glyphs.createSpan({ cls: 'moon-sky-glyph', text: planetGlyph(p1) });
        glyphs.createSpan({ cls: 'moon-sky-aspect-symbol', text: symbol });
        glyphs.createSpan({ cls: 'moon-sky-glyph', text: planetGlyph(p2) });
        const text = row.createSpan({ cls: 'moon-sky-aspect-label', text: label });
        if (tag) text.createSpan({ cls: 'moon-sky-tag', text: tag });
        row.createSpan({ cls: 'moon-sky-num', text: `${orb}°` });
    }

    /* ── Transits to the default chart ── */

    private shownTransits(snap: SkySnapshot): NatalTransit[] {
        const settings = this.plugin.settings;
        return (snap.transits ?? [])
            .filter(t => settings.planets[t.transit.planet as PlanetName])
            .filter(t => {
                const name = natalAspectName(t.aspect);
                return name !== null && settings.aspects[name];
            })
            .sort((a, b) => parseFloat(a.orb) - parseFloat(b.orb));
    }

    private renderTransits(root: HTMLElement, snap: SkySnapshot): void {
        if (this.isHidden('transits')) return;
        const chart = snap.chartName;
        const title = chart ? `Transits to ${chart}` : 'Transits to your chart';
        const all = this.shownTransits(snap);
        const shown = all.slice(0, MAX_TRANSIT_ROWS);
        const natalName = (t: NatalTransit) => t.natal.planet ?? t.natal.point ?? 'natal point';
        const body = this.section(root, 'transits', title, shown.length
            ? () => shown.map(t =>
                `- ${t.transit.planet} ${t.aspect} natal ${natalName(t)} (orb ${t.orb}°${t.phase ? `, ${t.phase}` : ''})`).join('\n')
            : undefined);
        if (!chart) {
            this.note(body, 'Pick a default chart in Obsidian Moon settings → Natal Chart to see transits to it here.');
            return;
        }
        if (!snap.transits) {
            this.note(body, `Transits unavailable: ${snap.errors.transits ?? 'no data'}`, 'moon-sky-note moon-sky-note-warn');
            return;
        }
        if (shown.length === 0) {
            this.note(body, `Nothing within ${this.plugin.settings.natalOrb}° right now.`);
            return;
        }
        const list = body.createDiv({ cls: 'moon-sky-aspects' });
        for (const t of shown) {
            const aspectName = natalAspectName(t.aspect) as AspectName;
            // `phase` is the direction of travel; the server's isExact flag only
            // means "within a degree", so it is not shown as "exact".
            this.aspectRow(list, t.transit.planet, t.symbol || ASPECT_SYMBOLS[aspectName], natalName(t),
                `${t.transit.planet} ${t.aspect} ${natalName(t)}`, t.orb, t.phase ?? '');
        }
        if (all.length > shown.length) this.note(body, `Tightest ${shown.length} of ${all.length}.`);
    }

    /* ── Coming up ── */

    private upcomingRows(snap: SkySnapshot): UpcomingRow[] {
        const rows: UpcomingRow[] = [];
        for (const s of snap.stations ?? []) {
            rows.push({
                utc: s.utc,
                when: eventTimeLabel(s, 'UTC'),
                glyph: planetGlyph(s.planet),
                text: `${s.planet} stations ${s.type.toLowerCase()}`,
                detail: `${s.degreeInSign}° ${s.sign}`,
            });
        }
        for (const i of snap.ingresses ?? []) {
            rows.push({
                utc: i.utc,
                when: eventTimeLabel(i, 'UTC'),
                glyph: planetGlyph(i.planet),
                text: `${i.planet} enters ${i.toSign}`,
                detail: i.isRetrograde ? `retrograde, from ${i.fromSign}` : `from ${i.fromSign}`,
            });
        }
        for (const e of snap.eclipses ?? []) {
            rows.push({
                utc: e.utc,
                when: eclipseTimeLabel(e),
                glyph: e.category === 'lunar' ? '🌕' : '🌑',
                text: `${e.type} eclipse`,
                detail: e.sign && e.degreeInSign ? `${e.degreeInSign}° ${e.sign}` : '',
            });
        }
        return upcomingEvents(rows, snap.fetchedAt).slice(0, MAX_UPCOMING_ROWS);
    }

    private renderUpcoming(root: HTMLElement, snap: SkySnapshot): void {
        if (this.isHidden('upcoming')) return;
        const days = this.plugin.settings.sidebar.upcomingDays;
        const rows = this.upcomingRows(snap);
        const body = this.section(root, 'upcoming', `Coming up · next ${days} days`, rows.length
            ? () => rows.map(r => `- ${r.when} — ${r.text}${r.detail ? ` (${r.detail})` : ''}`).join('\n')
            : undefined);

        const failed = (['stations', 'ingresses', 'eclipses'] as const).filter(k => snap.errors[k]);
        if (rows.length === 0 && failed.length === 0) {
            this.note(body, 'No stations, sign changes or eclipses in this window.');
        }
        const list = body.createDiv({ cls: 'moon-sky-upcoming' });
        for (const r of rows) {
            const row = list.createDiv({ cls: 'moon-sky-event' });
            row.createSpan({ cls: 'moon-sky-glyph', text: r.glyph, attr: { 'aria-hidden': 'true' } });
            const text = row.createDiv({ cls: 'moon-sky-event-text' });
            text.createDiv({ text: r.text });
            text.createDiv({
                cls: 'moon-sky-sub',
                text: [r.when, r.detail].filter(Boolean).join(' · '),
            });
        }
        if (rows.some(r => !r.utc)) {
            this.note(body, 'Times marked UTC come from an older Sweph-server and can be hours late.', 'moon-sky-note moon-sky-note-warn');
        }
        for (const k of failed) {
            this.note(body, `${k[0].toUpperCase()}${k.slice(1)} unavailable: ${snap.errors[k]}`, 'moon-sky-note moon-sky-note-warn');
        }
    }

    /* ── 9 Star Ki ── */

    private renderKi(root: HTMLElement, snap: SkySnapshot): void {
        if (this.isHidden('ki') || !snap.ki) return;
        const ki = snap.ki;
        const body = this.section(root, 'ki', '9 Star Ki', () => formatKiReport(ki));
        const wrap = body.createDiv({ cls: 'moon-sky-ki' });
        wrap.createDiv({ cls: 'moon-sky-ki-seq', text: ki.sequence });
        const parts = wrap.createDiv({ cls: 'moon-sky-ki-parts' });
        for (const [label, t] of [['Year', ki.year], ['Month', ki.month], ['Third', ki.third]] as const) {
            const row = parts.createDiv({ cls: 'moon-sky-ki-part' });
            row.createSpan({ cls: 'moon-sky-sub', text: label });
            row.createSpan({ text: `${t.number} ${t.trigram} ${t.name}` });
        }
        if (!ki.exact) {
            this.note(body, 'From fixed calendar dates — can be a day off near a Ki month or year change.');
        }
    }

    /* ── Hexagram of the hour ── */

    private renderHexagram(root: HTMLElement, snap: SkySnapshot): void {
        if (this.isHidden('hexagram') || !snap.hexagram) return;
        const cast = snap.hexagram;
        const body = this.section(root, 'hexagram', 'Hexagram of the hour', () => formatCast(cast));
        const wrap = body.createDiv({ cls: 'moon-sky-hex' });
        this.hexFigure(wrap.createDiv({ cls: 'moon-sky-hex-figure' }), cast.lines);
        const info = wrap.createDiv({ cls: 'moon-sky-hex-info' });
        info.createDiv({ cls: 'moon-sky-hex-name', text: `${cast.primary.number} · ${cast.primary.name}` });
        info.createDiv({ cls: 'moon-sky-sub', text: `${cast.primary.upper} above, ${cast.primary.lower} below` });
        if (cast.relating) {
            info.createDiv({
                cls: 'moon-sky-sub',
                text: `Line ${cast.changingLines.join(', ')} changing → ${cast.relating.number} ${cast.relating.name}`,
            });
        }
        this.note(body, 'Plum Blossom, from the lunar date and double-hour.');
    }

    private hexFigure(parent: HTMLElement, lines: HexagramLine[]): void {
        for (let i = 5; i >= 0; i--) {
            const l = lines[i];
            const line = parent.createDiv({
                cls: 'moon-sky-hex-line' + (l.yin ? ' is-yin' : ' is-yang') + (l.changing ? ' is-changing' : ''),
            });
            line.createSpan({ cls: 'moon-sky-hex-seg' });
            if (l.yin) line.createSpan({ cls: 'moon-sky-hex-seg' });
        }
    }

    /* ── Insert into the note ── */

    private targetEditor(): Editor | null {
        const workspace = this.app.workspace as any;
        const active: Editor | undefined = workspace.activeEditor?.editor;
        if (active) return active;
        const leaf = typeof workspace.getMostRecentLeaf === 'function'
            ? workspace.getMostRecentLeaf(workspace.rootSplit)
            : null;
        const view = leaf?.view;
        return view instanceof MarkdownView ? view.editor : null;
    }

    private async insert(text: string): Promise<void> {
        if (!text) return;
        const editor = this.targetEditor();
        if (editor) {
            editor.replaceSelection(text);
            new Notice('Inserted into your note.');
            return;
        }
        try {
            await navigator.clipboard.writeText(text);
            new Notice('No note is open — copied to the clipboard instead.');
        } catch {
            new Notice('No note is open to insert into.');
        }
    }
}
