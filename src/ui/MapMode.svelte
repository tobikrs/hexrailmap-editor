<script lang="ts">
  import ReportButton from './ReportButton.svelte';
  import { detailOf, reporting, type ReportRequest } from './reporting.svelte.ts';
  import { onMount, tick, untrack } from 'svelte';
  import { turnedFor } from '../core/formats.ts';
  import { boardSize, HEX_MM, type Point } from '../core/hex.ts';
  import { cornerFor, fieldUnder, frameAt, latticeAt, stepFor } from '../geo/live/grid.ts';
  import { DEFAULT_DICE, townNumbers, wishFor, type Dice } from '../core/dice.ts';
  import { diceOf } from '../core/plan.ts';
  import { DEFAULT_OPTIONS, type GenerateOptions } from '../geo/generate/types.ts';
  import { needs } from '../geo/live/live-map.ts';
  import { GeoLoadError } from '../geo/load.ts';
  import { lonLatToWorld, nominalKm, projectionOf, toMm, worldPerMmOf, type Frame } from '../geo/mercator.ts';
  import { searchPlaces, type SearchHit } from '../geo/search.ts';
  import { SEARCH_DOWN } from '../geo/services.ts';
  import { BORDER_SOURCE, MAP_SOURCE, planSources, SEARCH_SOURCE } from '../geo/sources.ts';
  import type { CountryChoice } from '../geo/live/preview.ts';
  import AboutDialog from './AboutDialog.svelte';
  import { browserServices } from './browser-services.ts';
  import DiceDialog from './DiceDialog.svelte';
  import type { Editor } from './editor.svelte.ts';
  import { isBlank } from './hand-work.ts';
  import Icon from './Icon.svelte';
  import { excerptKey, excerptOfFrame, fitFrame, MapCamera, type Excerpt } from './map-camera.ts';
  import { blockSummary, frameSummary, measureRun } from './map-measure.ts';
  import MapSettings from './MapSettings.svelte';
  import Overview from './Overview.svelte';
  import type { MapStart } from './shell.ts';
  import { MapSession, pointIn } from './map-session.svelte.ts';

  let { editor, start = {}, onclose }: { editor: Editor; start?: MapStart; onclose: () => void } = $props();

  /** Excerpt for plans without a relation to the Earth: Germany. */
  const GERMANY = { lat: 51.2, lon: 10.3, metersPerField: 38_000 };
  /** Keyboard with shift: this many fields at once. */
  const LEAP = 8;
  /** This long a slider rests before computing. */
  const PAUSE = 150;
  /**
   * On the left the column with the settings (272 points including margin), on the right the zoom buttons; as
   * in the CSS.
   */
  const SIDE_LEFT = 296;
  const SIDE_RIGHT = 64;
  /** From this scale on, coasts and countries are recognisable on the map itself. */
  const OVERVIEW_BELOW = 15_000;

  // The frame starts with the size of the plan; if the plan changes, the mode is long closed.
  let cols = $state(untrack(() => editor.plan.cols));
  let rows = $state(untrack(() => editor.plan.rows));
  const board = $derived(boardSize(cols, rows));
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Both are fixed on opening and do not change: the bar at the bottom stays the same height.
  const origin = untrack(() => editor.plan);
  const placed = origin.geo !== undefined;
  const warning = untrack(() =>
    placed ? (editor.handWork ? 'hand' : null) : isBlank(origin) ? null : 'drawn',
  );
  const heading = placed ? 'Ausschnitt ändern' : 'Aus echter Landschaft';

  /** What map mode starts with; for older plans with borders the home country is added. */
  // Dice belong to the plan: “Ausschnitt ändern” (change excerpt) keeps them, a new plan starts with two W6.
  const dice = placed ? diceOf(origin) : DEFAULT_DICE;
  const most = townNumbers(dice).length;
  let initial: GenerateOptions = {
    ...DEFAULT_OPTIONS,
    ...origin.settings,
    dice,
    numbers: Math.min(origin.settings?.numbers ?? most, most),
  };
  /** What is in the column; the session follows after a short rest. */
  let options = $state.raw<GenerateOptions>(initial);
  let abroad = $state(initial.home !== null || (!origin.settings && origin.borders.size > 0));
  let inFrame = $state.raw<CountryChoice[] | null>(null);
  let names = $state.raw<ReadonlyMap<string, string>>(new Map());
  /** Excerpt on opening, to recognise what is unchanged. */
  let startKey = '';

  let dialog: HTMLDialogElement;
  let surface: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let searchField: HTMLInputElement;
  let width = $state(0);
  let height = $state(0);
  let headerHeight = $state(0);
  let footerHeight = $state(0);

  let session = $state.raw<MapSession | null>(null);
  /** The excerpt under the frame, new only when it changes. */
  let here = $state.raw<({ key: string; frame: Frame } & Excerpt) | null>(null);
  /** Waiting on “Übernehmen” (apply) until the plan is finished. */
  let taking = $state(false);
  /** Whether the complete list of sources is open. */
  let showSources = $state(false);
  let showAbout = $state(false);
  /** The overview starts folded in low windows, where the column needs the height. */
  let showOverview = $state(innerHeight >= 800);

  let query = $state('');
  let hits = $state.raw<SearchHit[] | null>(null);
  let searching = $state(false);
  let searchError = $state('');
  /** Set if the search failed through a fault of the app and not of its service. */
  let searchFault = $state('');
  /** Place searched for last, as the title for the plan. */
  let found: { name: string; lat: number; lon: number } | null = null;
  /** The search hit flown to; its extent may call for the other orientation. */
  let area = $state.raw<SearchHit | null>(null);

  const status = $derived(session?.status ?? 'loading');

  /** For the measurements: from releasing or the last change to the finished plan. */
  let since = performance.now();
  let waiting = true;
  let planSeconds = $state<number | null>(null);
  $effect(() => {
    const now = performance.now();
    if (status === 'ready') {
      if (waiting) planSeconds = (now - since) / 1000;
      waiting = false;
    } else if (status === 'moving' || !waiting) {
      since = now;
      waiting = true;
    }
  });
  const settled = $derived(session?.settled ?? null);
  const notes = $derived(settled?.notes ?? []);

  const length = (meters: number): string =>
    meters >= 10_000
      ? `${Math.round(meters / 1000).toLocaleString('de-DE')} km`
      : `${(meters / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} km`;
  const scale = $derived.by(() => {
    if (!here) return null;
    const { metersPerField } = here.frame;
    return {
      field: `${length(metersPerField)} je Feld`,
      area: `${length((metersPerField * board.width) / HEX_MM)} × ${length((metersPerField * board.height) / HEX_MM)}`,
    };
  });
  const sources = $derived.by(() => {
    if (!here) return [];
    const bundled = needs(here.lattice);
    return [
      ...planSources(here.frame, { elevation: true, borders: false }),
      ...(options.home === null ? [] : [`${BORDER_SOURCE}, faktischer Stand`]),
      ...(bundled.lands ? ['Küsten und große Flüsse: Natural Earth'] : bundled.rivers ? ['Große Flüsse: Natural Earth'] : []),
      SEARCH_SOURCE,
    ];
  });

  const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;
  const summary = $derived(
    settled &&
      [
        counted(settled.stats.towns, 'Ort', 'Orte'),
        counted(settled.stats.specials, 'Sonderziel', 'Sonderziele'),
        counted(settled.stats.ferries, 'Fähre', 'Fähren'),
      ].join(', '),
  );

  /**
   * A plan with a map reference opens exactly where it lies. Without one, it continues at the place visited
   * last, on one of the zoom levels.
   */
  function startExcerpt(): Excerpt {
    const { geo } = editor.plan;
    if (geo) return excerptOfFrame({ ...geo, cols, rows });
    const spot = editor.mapSpot ?? GERMANY;
    const lattice = latticeAt(stepFor(nominalKm(worldPerMmOf(spot))));
    return { lattice, corner: cornerFor(lattice, lonLatToWorld(spot.lon, spot.lat), cols, rows) };
  }

  // ---------- Cycle ----------

  let frames: number[] = [];
  let lastFrame = 0;
  let wasMoving = false;
  let measuring = $state(false);
  let live = $state.raw({ frames: '', blocks: '' });
  let report = $state('');
  let progress = $state('');
  let run: AbortController | null = null;

  onMount(() => {
    dialog.showModal();
    const context = canvas.getContext('2d')!;
    let request = 0;
    let shown = 0;
    const tick = (now: number) => {
      request = requestAnimationFrame(tick);
      if (!session) return;
      const moving = session.camera.moving;
      session.frame(now, context);
      const excerpt = session.camera.excerpt;
      const key = `${excerptKey(excerpt)}|${cols}x${rows}`;
      if (here?.key !== key) {
        here = { ...excerpt, key, frame: frameAt(excerpt.lattice, excerpt.corner, cols, rows) };
      }
      if (moving && wasMoving) frames.push(now - lastFrame);
      if (frames.length > 240) frames = frames.slice(-240);
      wasMoving = moving;
      lastFrame = now;
      if (measuring && now - shown > 500) {
        shown = now;
        live = { frames: frameSummary(frames), blocks: blockSummary(session.blockTimes.slice(-400)) };
      }
    };
    request = requestAnimationFrame(tick);
    if (start.place) {
      query = start.place;
      void find(start.place);
    }
    if (start.place || start.search) searchField.focus();
    else surface.focus();
    return () => {
      cancelAnimationFrame(request);
      clearTimeout(timer);
      run?.abort();
      // Without a relation to the Earth, the next visit opens at this spot again.
      if (here) editor.mapSpot = { lat: here.frame.lat, lon: here.frame.lon, metersPerField: here.frame.metersPerField };
      session?.stop();
    };
  });

  // Frame and drawing area follow the window.
  $effect(() => {
    if (width === 0 || height === 0 || headerHeight === 0 || footerHeight === 0) return;
    const insets = { top: headerHeight + 8, right: SIDE_RIGHT, bottom: footerHeight + 8, left: SIDE_LEFT };
    const screen = { width, height, dpr: Math.min(2, devicePixelRatio || 1) };
    const box = fitFrame(screen, insets, cols, rows);
    untrack(() => {
      dialog.dataset.frame = [box.x, box.y, box.width, box.height].map((value) => value.toFixed(2)).join(',');
      canvas.width = Math.round(screen.width * screen.dpr);
      canvas.height = Math.round(screen.height * screen.dpr);
      if (session && (session.cols !== cols || session.rows !== rows)) session.resizePlan(cols, rows, box);
      if (!session) {
        const camera = new MapCamera({ cols, rows, box, start: startExcerpt(), calm });
        session = new MapSession(camera, cols, rows, calm);
        session.change(initial);
        startKey = excerptKey(camera.excerpt);
        // An older plan with borders does not know which country was meant: the one in the middle.
        if (abroad && initial.home === null) void chooseMiddle(true);
      }
      session.resize(screen, box);
    });
  });

  // ---------- Settings ----------

  let pending: Partial<GenerateOptions> = {};
  let timer: ReturnType<typeof setTimeout> | undefined;

  function change(changes: Partial<GenerateOptions>): void {
    taking = false;
    const next = { ...options, ...changes };
    next.home = next.home?.length ? next.home : null;
    options = next;
    pending = { ...pending, ...changes };
    clearTimeout(timer);
    timer = setTimeout(commit, PAUSE);
  }

  /** Hand what is still waiting to the session right away. */
  function commit(): void {
    clearTimeout(timer);
    if (Object.keys(pending).length > 0) session?.change(pending);
    pending = {};
  }

  function setSize(wide: number, tall: number): void {
    taking = false;
    [cols, rows] = [wide, tall];
  }

  function setAbroad(on: boolean): void {
    abroad = on;
    if (on) void chooseMiddle(false);
    else change({ home: null });
    commit();
  }

  /** The country in the centre of the frame; if there is water there, the nearest one around it. */
  async function chooseMiddle(fromPlan: boolean): Promise<void> {
    if (!session) return;
    const { lattice, corner } = session.camera.excerpt;
    for (let reach = 0; reach < Math.max(cols, rows) / 2; reach = 2 * reach + 1) {
      const size = 2 * reach + 1;
      const first = fieldUnder(corner, (cols >> 1) - reach, (rows >> 1) - reach);
      const found = await session.countries({ lattice, corner: first, cols: size, rows: size });
      if (!found) return;
      const [country] = found;
      if (!country) continue;
      // By now someone may have chosen or switched it off themselves.
      if (!abroad || options.home !== null) return;
      names = new Map([...names, [country.id, country.name]]);
      if (fromPlan) initial = { ...initial, home: [country.id] };
      change({ home: [country.id] });
      commit();
      return;
    }
  }

  let listed = '';
  // The list of countries only changes at rest.
  $effect(() => {
    if (!session || !abroad || !here || status === 'moving') return;
    const asked = here.key;
    untrack(() => {
      if (asked === listed) return;
      listed = asked;
      void session!.countries().then((found) => {
        if (asked !== listed) return;
        if (!found) {
          listed = '';
          return;
        }
        inFrame = found;
        names = new Map([...names, ...found.map(({ id, name }) => [id, name] as const)]);
      });
    });
  });

  // ---------- Dice ----------

  let showDice = $state(false);

  function openDice(): void {
    taking = false;
    showDice = true;
  }

  function setDice(dice: Dice): void {
    change({ dice, numbers: wishFor(options.numbers, options.dice, dice) });
    commit();
  }

  /**
   * The numbers the finished plan really carries; `null` as long as there is none for exactly what
   * the column and the frame show.
   */
  const given = $derived(
    status === 'ready' &&
      settled &&
      settled.plan.cols === cols &&
      settled.plan.rows === rows &&
      JSON.stringify(settled.options) === JSON.stringify(options)
      ? settled.stats.numbers
      : null,
  );

  // ---------- Moving ----------

  /** Every movement cancels a waiting “Übernehmen” (apply). */
  function steer(move: (camera: MapCamera, now: number) => void): void {
    if (!session) return;
    taking = false;
    move(session.camera, performance.now());
  }

  let dragging = $state(false);

  function onpointerdown(event: PointerEvent): void {
    if (event.button > 1 || dragging) return;
    event.preventDefault();
    surface.focus();
    hits = null;
    showSources = false;
    surface.setPointerCapture(event.pointerId);
    dragging = true;
    session!.held = true;
    steer((camera, now) => camera.dragStart(pointIn(surface, event), now));
  }
  function onpointermove(event: PointerEvent): void {
    if (dragging) steer((camera, now) => camera.dragMove(pointIn(surface, event), now));
  }
  function onpointerup(): void {
    if (!dragging) return;
    dragging = false;
    session!.held = false;
    steer((camera, now) => camera.dragEnd(now));
  }

  // As a non-passive listener, otherwise the browser zooms the whole page along.
  $effect(() => {
    const onwheel = (event: WheelEvent) => {
      event.preventDefault();
      steer((camera, now) => camera.wheel(event, pointIn(surface, event), now));
    };
    surface.addEventListener('wheel', onwheel, { passive: false });
    return () => surface.removeEventListener('wheel', onwheel);
  });

  const zoom = (steps: number, at: Point | null = null) => steer((camera, now) => camera.zoom(steps, at, now));
  const pan = (dx: number, dy: number) => steer((camera, now) => camera.pan(dx, dy, now));
  const reset = () => steer((camera, now) => camera.reset(now));

  // ---------- Searching ----------

  function search(event: SubmitEvent): void {
    event.preventDefault();
    void find(query.trim());
  }

  async function find(wanted: string): Promise<void> {
    if (!wanted || searching) return;
    searching = true;
    searchError = searchFault = '';
    hits = null;
    reporting.remember(wanted);
    try {
      hits = await searchPlaces(wanted, browserServices);
      reporting.remember(...hits.flatMap((hit) => [hit.name, hit.detail]));
    } catch (reason) {
      if (!(reason instanceof GeoLoadError)) searchFault = detailOf(reason);
      console.warn('Ortssuche fehlgeschlagen', reason);
      searchError = reason instanceof GeoLoadError ? `${SEARCH_DOWN} Die Karte lässt sich auch von Hand verschieben.` : 'Die Suche hat nicht geklappt.';
    } finally {
      searching = false;
    }
  }

  /** What a report from here carries: the error and, only offered, the excerpt. */
  const faultReport = (error: string): ReportRequest => ({
    error,
    generator: true,
    ...(here && { excerpt: { lat: here.frame.lat, lon: here.frame.lon, metersPerField: here.frame.metersPerField, cols, rows } }),
  });

  const holds = (frame: Frame, { lat, lon }: { lat: number; lon: number }): boolean => {
    const { x, y } = toMm(projectionOf(frame), lonLatToWorld(lon, lat));
    return x >= 0 && y >= 0 && x <= board.width && y <= board.height;
  };

  /** Offered only, never applied by itself; gone once the area has been left behind. */
  const offer = $derived.by(() => {
    if (!area?.size) return null;
    if (status !== 'moving' && here && !holds(here.frame, area)) return null;
    const format = turnedFor(cols, rows, area.size);
    return format && { format, name: area.name };
  });

  /** Unlike the size buttons, this also fits the zoom to the area again. */
  async function takeOffer(): Promise<void> {
    if (!offer || !area) return;
    const hit = area;
    setSize(offer.format.cols, offer.format.rows);
    // The camera takes the new frame first.
    await tick();
    goTo(hit);
  }

  function goTo(hit: SearchHit): void {
    // The place fills the frame with some surroundings.
    const metersPerField = hit.size
      ? Math.max(hit.size.width / board.width, hit.size.height / board.height) * HEX_MM * 1.15
      : 1000;
    found = { name: hit.name, lat: hit.lat, lon: hit.lon };
    area = hit;
    hits = null;
    surface.focus();
    steer((camera, now) => camera.show({ lat: hit.lat, lon: hit.lon, metersPerField }, now));
  }

  // ---------- Apply and cancel ----------

  /**
   * Title: the searched place if it lies within the frame, otherwise the previous one as long as the area is
   * the same.
   */
  function titleFor(frame: Frame): string {
    if (found && holds(frame, found)) return found.name;
    const old = editor.plan;
    return old.geo && holds(frame, old.geo) ? old.title : '';
  }

  /** Same excerpt and same settings as on opening: then the plan stays, including handwork. */
  function unchanged(): boolean {
    if (!placed || !session) return false;
    const sorted = ({ home, ...rest }: Readonly<GenerateOptions>) => JSON.stringify({ ...rest, home: home && [...home].sort() });
    const same = cols === origin.cols && rows === origin.rows && excerptKey(session.camera.excerpt) === startKey;
    return same && sorted(session.options) === sorted(initial);
  }

  function apply(): void {
    const made = session?.current;
    if (!made) return;
    const frame = frameAt(made.excerpt.lattice, made.excerpt.corner, cols, rows);
    editor.replace({ ...made.plan, title: titleFor(frame) }, 'Ausschnitt übernehmen');
    editor.markPristine();
    editor.filePlan = null;
    editor.notify('Dein Plan ist da. Zurück zum Ausschnitt führt die Taste K.');
    dialog.close();
  }

  function accept(): void {
    if (!session) return;
    commit();
    if (unchanged()) dialog.close();
    else if (session.current) apply();
    else if (status !== 'error') taking = true;
  }

  $effect(() => {
    if (!taking) return;
    if (status === 'ready') untrack(apply);
    else if (status === 'error') taking = false;
  });

  // ---------- Keyboard ----------

  function onkeydown(event: KeyboardEvent): void {
    // The keys belong to map mode; the editor behind it does not listen.
    event.stopPropagation();
    const key = event.key;
    if (event.ctrlKey || event.metaKey) {
      if (key.toLowerCase() === 'k') searchField.focus();
      else if (!['s', 'p', 'o'].includes(key.toLowerCase())) return;
      event.preventDefault();
      return;
    }
    if (event.altKey) return;
    if (event.target instanceof HTMLInputElement) {
      if (key === 'Escape') {
        hits = null;
        searchError = '';
        surface.focus();
        event.preventDefault();
      }
      return;
    }
    const step = event.shiftKey ? LEAP : 1;
    if (key === 'Escape' && showSources) showSources = false;
    else if (key === 'Escape' && hits) hits = null;
    else if (key === 'ArrowLeft') pan(-step, 0);
    else if (key === 'ArrowRight') pan(step, 0);
    // Two rows, so that one lands exactly on fields again.
    else if (key === 'ArrowUp') pan(0, event.shiftKey ? -LEAP : -2);
    else if (key === 'ArrowDown') pan(0, event.shiftKey ? LEAP : 2);
    else if (key === '+' || key === '=') zoom(1);
    else if (key === '-') zoom(-1);
    else if (key === '0') reset();
    else if (key === '/') searchField.focus();
    else if (key.toLowerCase() === 'm') measuring = !measuring;
    else if (key === 'Enter' && event.target === surface) accept();
    else return;
    event.preventDefault();
  }

  async function measure(): Promise<void> {
    if (!session || run) return;
    const current = (run = new AbortController());
    report = '';
    taking = false;
    try {
      report = await measureRun(session, (text) => (progress = text), current.signal);
    } catch (reason) {
      if (!current.signal.aborted) console.warn('Messlauf abgebrochen', reason);
    } finally {
      progress = '';
      run = null;
    }
  }
</script>

<dialog
  bind:this={dialog}
  class="mapmode"
  aria-label={heading}
  data-testid="kartenmodus"
  data-state={status}
  data-lattice={here?.lattice.id}
  data-corner={here && `${here.corner.col},${here.corner.row}`}
  data-lat={here?.frame.lat}
  data-lon={here?.frame.lon}
  data-meters={here?.frame.metersPerField}
  {onclose}
  {onkeydown}
>
  <!-- The area is operated with pointer and keys. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    bind:this={surface}
    class={{ surface: true, dragging }}
    role="application"
    tabindex="0"
    aria-label="Karte unter dem Rahmen. Pfeiltasten verschieben, Plus und Minus zoomen, Eingabetaste übernimmt, Escape bricht ab."
    data-testid="flaeche"
    bind:clientWidth={width}
    bind:clientHeight={height}
    {onpointerdown}
    {onpointermove}
    {onpointerup}
    onpointercancel={onpointerup}
    ondblclick={(e) => zoom(e.shiftKey ? -1 : 1, pointIn(surface, e))}
    oncontextmenu={(e) => e.preventDefault()}
  >
    <canvas bind:this={canvas}></canvas>
  </div>

  <header bind:clientHeight={headerHeight}>
    <button type="button" class="card cancel" title="Abbrechen: Der Plan bleibt, wie er war (Escape)" onclick={() => dialog.close()}>
      <Icon name="close" /> Abbrechen
    </button>
    <div class="search">
      <form class="card" role="search" onsubmit={search}>
        <Icon name="search" />
        <input
          bind:this={searchField}
          bind:value={query}
          type="text"
          aria-label="Ort suchen"
          aria-keyshortcuts="/"
          autocomplete="off"
          spellcheck="false"
          placeholder="Ort suchen, z. B. Bodensee"
        />
        <button type="submit" class="quiet" disabled={searching || !query.trim()}>{searching ? 'Sucht …' : 'Suchen'}</button>
      </form>
      {#if hits}
        <ul class="card hits" aria-label="Treffer">
          {#each hits as hit, i (i)}
            <li>
              <button type="button" class="quiet" onclick={() => goTo(hit)}>
                <b>{hit.name}</b>{#if hit.detail}<small>{hit.detail}</small>{/if}
              </button>
            </li>
          {:else}
            <li class="note">Kein Ort gefunden.</li>
          {/each}
        </ul>
      {:else if searchError}
        <div class="card hits">
          <p class="alert error" role="alert"><Icon name="error" /><span>{searchError}</span></p>
          {#if searchFault}<ReportButton quiet request={{ error: `${searchError}\n${searchFault}` }} />{/if}
        </div>
      {/if}
    </div>
    <span></span>
  </header>

  <div class="column">
    <div class="card">
      <MapSettings
        {heading}
        {options}
        {abroad}
        {inFrame}
        {names}
        {notes}
        {given}
        ondice={openDice}
        {cols}
        {rows}
        onsize={setSize}
        {offer}
        onoffer={takeOffer}
        onchange={change}
        oncommit={commit}
        onabroad={setAbroad}
      />
    </div>
    {#if here && here.frame.metersPerField < OVERVIEW_BELOW}
      <div class="overview">
        <Overview frame={here.frame} bind:open={showOverview} />
      </div>
    {/if}
  </div>

  <div class="card zoom" role="group" aria-label="Zoom">
    <button type="button" class="quiet icon" aria-label="Näher heran" title="Näher heran (+)" onclick={() => zoom(1)}><Icon name="plus" /></button>
    <button type="button" class="quiet icon" aria-label="Weiter weg" title="Weiter weg (−)" onclick={() => zoom(-1)}><Icon name="minus" /></button>
    <button type="button" class="quiet icon" aria-label="Zurück zum Anfang" title="Zurück zum ersten Ausschnitt (0)" onclick={reset}><Icon name="fit" /></button>
  </div>

  {#if measuring}
    <section class="card meter" aria-label="Messwerte" data-testid="messwerte">
      <h2>Messwerte</h2>
      <p><small>Beim Bewegen</small>{live.frames}</p>
      <p><small>Rechenzeit je Block</small>{live.blocks}</p>
      <p data-testid="planzeit">
        <small>Bis zum fertigen Plan</small>{planSeconds === null ? 'noch kein Plan' : `${planSeconds.toLocaleString('de-DE', { maximumFractionDigits: 1 })} s bei ${cols} × ${rows} Feldern`}
      </p>
      <p class="note">Ziel sind mindestens 50 Bilder je Sekunde.</p>
      {#if progress}<p role="status">{progress}</p>{/if}
      {#if report}
        <textarea readonly rows="11" aria-label="Messbericht">{report}</textarea>
      {/if}
      <div>
        <button type="button" onclick={measure} disabled={!!progress}>Messlauf starten</button>
        {#if report}<button type="button" onclick={() => navigator.clipboard.writeText(report)}>Kopieren</button>{/if}
      </div>
    </section>
  {/if}

  <footer bind:clientHeight={footerHeight}>
    <div class="card bar">
      <!-- The bar is always the same height: if it grew with a message, the frame would jump. -->
      <div class="info">
        <div class="readout">
          <p class="scale tabular" data-testid="massstab" hidden={status === 'error'}>
            {#if scale}<b>{scale.field}</b> <span class="note">{scale.area}</span>{/if}
          </p>
          <p class={['state', { problem: status === 'error' }]} role="status" data-testid="kartenstatus">
            {#if status === 'error'}
              <Icon name="error" /><span>{session?.problem}</span>
              {#if session?.fault}<ReportButton quiet request={faultReport(`${session.problem}\n${session.fault}`)} />{/if}
            {:else if status === 'ready'}
              <Icon name="ok" /><span>Plan fertig: {summary}</span>
            {:else if status === 'computing'}
              <i class="spinner"></i><span>Orte und Plan werden berechnet …</span>
            {:else if status === 'loading'}
              <i class="spinner"></i><span>Gelände wird geladen …</span>
            {:else}
              <span class="note">Anhalten zeigt den fertigen Plan.</span>
            {/if}
          </p>
        </div>
        {#if warning === 'hand'}
          <p class="alert warning" data-testid="handarbeit">
            <Icon name="warning" /><span>Ersetzt deine Änderungen. Der alte Plan bleibt unter „Frühere Pläne“.</span>
          </p>
        {:else if warning === 'drawn'}
          <p class="alert drawn" data-testid="gezeichnet">
            <Icon name="file" /><span>Dein gezeichneter Plan bleibt unter „Datei“ &gt; „Frühere Pläne“.</span>
          </p>
        {/if}
      </div>
      <button
        type="button"
        class="primary accept"
        title={status === 'error' ? 'Die Kartendaten noch einmal laden' : 'Diesen Ausschnitt als Plan übernehmen (Eingabetaste)'}
        onclick={() => (status === 'error' ? session?.retry() : accept())}
      >
        {status === 'error' ? 'Erneut versuchen' : taking ? 'Plan wird fertig …' : placed ? 'Ausschnitt übernehmen' : 'Neuen Plan anlegen'}
      </button>
    </div>
    <!-- Short in the corner; everything else, such as about the heights, on click. -->
    <div class="credits">
      <ul class="card sources" id="quellenliste" data-testid="quellen" hidden={!showSources}>
        {#each sources as source (source)}<li>{source}</li>{/each}
      </ul>
      <p>
        {MAP_SOURCE} ·
        <button type="button" aria-expanded={showSources} aria-controls="quellenliste" onclick={() => (showSources = !showSources)}>
          Alle Quellen
        </button>
        ·
        <button type="button" onclick={() => (showAbout = true)}>Über, Datenschutz</button>
      </p>
    </div>
  </footer>
</dialog>

<!-- Beside the map dialog, not inside it: its keys must not steer the map. -->
{#if showDice}
  <DiceDialog dice={options.dice} {cols} {rows} onapply={setDice} onclose={() => (showDice = false)} />
{/if}
{#if showAbout}
  <AboutDialog onclose={() => (showAbout = false)} />
{/if}

<style>
  .mapmode {
    width: 100vw;
    max-width: 100vw;
    height: 100vh;
    max-height: 100vh;
    margin: 0;
    padding: 0;
    border: 0;
    overflow: hidden;
    background: var(--desk);
    color: var(--ink);
  }
  .surface {
    position: absolute;
    inset: 0;
    cursor: grab;
    touch-action: none;
    user-select: none;
  }
  .surface.dragging {
    cursor: grabbing;
  }
  .surface:focus-visible {
    outline: 2px solid var(--line-strong);
    outline-offset: -4px;
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
  .card {
    border: 0;
    border-radius: var(--radius-panel);
    background: var(--paper);
    box-shadow:
      0 0 0 1px rgb(22 22 26 / 0.06),
      0 8px 24px -10px rgb(22 22 26 / 0.28);
  }
  /* Header and footer stand centred above and below the frame, next to the column. */
  header {
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    display: flex;
    justify-content: center;
    padding: var(--s2) 4rem var(--s2) 18.5rem;
    pointer-events: none;
  }
  header > *,
  footer > * {
    pointer-events: auto;
  }
  .cancel {
    position: absolute;
    top: var(--s2);
    left: var(--s2);
    min-height: 2.75rem;
    padding: 0 var(--s4);
    border-radius: 99px;
  }
  .search {
    position: relative;
    width: min(36rem, 100%);
  }
  .column {
    position: absolute;
    top: 3.75rem;
    bottom: var(--s2);
    left: var(--s2);
    display: flex;
    flex-direction: column;
    width: 17rem;
    pointer-events: none;
  }
  .column > .card {
    display: flex;
    flex-direction: column;
    min-height: 0;
    pointer-events: auto;
  }
  .overview {
    flex: none;
    align-self: flex-start;
    margin-top: auto;
    padding-top: var(--s2);
    pointer-events: auto;
  }
  form {
    display: flex;
    align-items: center;
    gap: var(--s2);
    min-height: 2.75rem;
    padding: 0 var(--s1) 0 var(--s4);
    border-radius: 99px;
  }
  .search form input {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: none;
    background: none;
  }
  /* The whole pill shows the focus, not a box inside it. */
  form:focus-within {
    box-shadow:
      0 0 0 2px var(--ink),
      0 8px 24px -10px rgb(22 22 26 / 0.28);
  }
  form button {
    border-radius: 99px;
  }
  .hits {
    position: absolute;
    z-index: 1;
    top: calc(100% + var(--s2));
    right: 0;
    left: 0;
    max-height: 50vh;
    padding: var(--s2);
    overflow-y: auto;
  }
  .hits button {
    justify-content: flex-start;
    width: 100%;
    white-space: normal;
    text-align: left;
  }
  .hits li.note {
    padding: var(--s2) var(--s3);
  }
  .zoom {
    position: absolute;
    top: 50%;
    right: var(--s2);
    display: grid;
    gap: 1px;
    padding: var(--s1);
    translate: 0 -50%;
  }
  .meter {
    position: absolute;
    top: 4rem;
    right: 4rem;
    display: grid;
    gap: var(--s2);
    width: 24rem;
    max-width: calc(100vw - 2 * var(--s2));
    max-height: calc(100vh - 12rem);
    padding: var(--s4);
    overflow-y: auto;
  }
  .meter small {
    display: block;
  }
  .meter textarea {
    width: 100%;
    font: inherit;
    font-size: var(--text-s);
  }
  .meter div {
    display: flex;
    gap: var(--s2);
  }
  footer {
    position: absolute;
    right: 4rem;
    bottom: 0;
    left: 18.5rem;
    display: grid;
    justify-items: center;
    gap: var(--s1);
    padding: var(--s2);
    pointer-events: none;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--s3);
    width: min(44rem, 100%);
    padding: var(--s2) var(--s2) var(--s2) var(--s4);
  }
  .info {
    flex: 1 1 18rem;
    min-width: 0;
  }
  .readout {
    height: 3rem;
    overflow: hidden;
    line-height: 1.5rem;
  }
  .scale {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .state {
    display: flex;
    align-items: center;
    gap: var(--s2);
    height: 1.5rem;
  }
  .state span {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .state :global(svg),
  .state :global(button) {
    flex: none;
  }
  /* An error message gets the room of both lines. */
  .state.problem {
    height: 3rem;
    font-size: var(--text-s);
    line-height: 1rem;
  }
  .state.problem span {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    white-space: normal;
  }
  .bar .alert {
    font-size: var(--text-s);
  }
  .bar .drawn :global(svg) {
    color: var(--muted);
  }
  .accept {
    min-height: 2.75rem;
    min-width: 13rem;
    padding: 0 var(--s4);
  }
  .spinner {
    flex: none;
    width: 1rem;
    height: 1rem;
    border: 2px solid var(--line);
    border-top-color: var(--ink);
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to {
      rotate: 1turn;
    }
  }
  .credits {
    position: relative;
    justify-self: end;
    font-size: 0.6875rem;
    line-height: 1.35;
    color: var(--muted);
  }
  .credits p {
    padding: 1px var(--s2);
    border-radius: var(--radius);
    background: var(--veil);
  }
  .credits button {
    min-height: 0;
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    color: var(--ink);
    text-decoration: underline;
  }
  .sources {
    position: absolute;
    right: 0;
    bottom: calc(100% + var(--s1));
    width: max-content;
    max-width: min(30rem, 100vw - 2 * var(--s2));
    max-height: 50vh;
    margin: 0;
    padding: var(--s2) var(--s3);
    overflow: auto;
    list-style: none;
    font-size: var(--text-s);
    color: var(--ink);
  }
  .sources li + li {
    margin-top: var(--s1);
  }
</style>
