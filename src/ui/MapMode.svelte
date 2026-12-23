<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { boardSize, HEX_MM, type Point } from '../core/hex.ts';
  import { cornerFor, frameAt, latticeAt, stepFor } from '../geo/live/grid.ts';
  import { needs } from '../geo/live/live-map.ts';
  import { GeoLoadError } from '../geo/load.ts';
  import { lonLatToWorld, nominalKm, projectionOf, toMm, worldPerMmOf, type Frame } from '../geo/mercator.ts';
  import { searchPlaces, type SearchHit } from '../geo/search.ts';
  import { MAP_SOURCE, planSources, SEARCH_SOURCE } from '../geo/sources.ts';
  import { browserServices } from './browser-services.ts';
  import type { Editor } from './editor.svelte.ts';
  import Icon from './Icon.svelte';
  import { excerptKey, excerptOfFrame, fitFrame, MapCamera, type Excerpt } from './map-camera.ts';
  import { blockSummary, frameSummary, measureRun } from './map-measure.ts';
  import { MapSession, pointIn } from './map-session.svelte.ts';

  let { editor, onclose }: { editor: Editor; onclose: () => void } = $props();

  /** Ausschnitt für Pläne ohne Bezug zur Erde: Deutschland. */
  const GERMANY = { lat: 51.2, lon: 10.3, metersPerField: 38_000 };
  /** Tastatur mit Umschalt: so viele Felder auf einmal. */
  const LEAP = 8;

  // Der Rahmen hat die Größe des Plans; ändert sich der Plan, ist der Modus längst zu.
  const { cols, rows } = untrack(() => editor.plan);
  const board = boardSize(cols, rows);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let dialog: HTMLDialogElement;
  let surface: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let searchField: HTMLInputElement;
  let width = $state(0);
  let height = $state(0);
  let headerHeight = $state(0);
  let footerHeight = $state(0);

  let session = $state.raw<MapSession | null>(null);
  /** Der Ausschnitt unter dem Rahmen, neu nur, wenn er sich ändert. */
  let here = $state.raw<({ key: string; frame: Frame } & Excerpt) | null>(null);
  /** Auf „Übernehmen“ gewartet, bis der Plan fertig ist. */
  let taking = $state(false);
  /** Ob die vollständige Liste der Quellen offen ist. */
  let showSources = $state(false);

  let query = $state('');
  let hits = $state.raw<SearchHit[] | null>(null);
  let searching = $state(false);
  let searchError = $state('');
  /** Zuletzt gesuchter Ort, als Titel für den Plan. */
  let found: { name: string; lat: number; lon: number } | null = null;

  const status = $derived(session?.status ?? 'loading');
  const settled = $derived(session?.settled ?? null);
  const handWork = $derived(editor.handWork);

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
   * Ein Plan mit Kartenbezug öffnet genau dort, wo er liegt. Ohne Bezug geht es an der zuletzt
   * besuchten Stelle weiter, auf einer der Zoomstufen.
   */
  function startExcerpt(): Excerpt {
    const { geo } = editor.plan;
    if (geo) return excerptOfFrame({ ...geo, cols, rows });
    const spot = editor.mapSpot ?? GERMANY;
    const lattice = latticeAt(stepFor(nominalKm(worldPerMmOf(spot))));
    return { lattice, corner: cornerFor(lattice, lonLatToWorld(spot.lon, spot.lat), cols, rows) };
  }

  // ---------- Takt ----------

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
      const key = excerptKey(excerpt);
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
    surface.focus();
    return () => {
      cancelAnimationFrame(request);
      run?.abort();
      // Ohne Bezug zur Erde öffnet der nächste Besuch wieder an dieser Stelle.
      if (here) editor.mapSpot = { lat: here.frame.lat, lon: here.frame.lon, metersPerField: here.frame.metersPerField };
      session?.stop();
    };
  });

  // Rahmen und Zeichenfläche folgen dem Fenster.
  $effect(() => {
    if (width === 0 || height === 0 || headerHeight === 0 || footerHeight === 0) return;
    const insets = { top: headerHeight + 8, right: 76, bottom: footerHeight + 8, left: 76 };
    const screen = { width, height, dpr: Math.min(2, devicePixelRatio || 1) };
    const box = fitFrame(screen, insets, cols, rows);
    untrack(() => {
      dialog.dataset.frame = [box.x, box.y, box.width, box.height].map((value) => value.toFixed(2)).join(',');
      canvas.width = Math.round(screen.width * screen.dpr);
      canvas.height = Math.round(screen.height * screen.dpr);
      if (!session) {
        const camera = new MapCamera({ cols, rows, box, start: startExcerpt(), calm });
        session = new MapSession(camera, cols, rows, calm);
      }
      session.resize(screen, box);
    });
  });

  // ---------- Bewegen ----------

  /** Jede Bewegung hebt ein wartendes „Übernehmen“ auf. */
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

  // Als nicht-passiver Listener, sonst zoomt der Browser die ganze Seite mit.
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

  // ---------- Suchen ----------

  async function search(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const wanted = query.trim();
    if (!wanted || searching) return;
    searching = true;
    searchError = '';
    hits = null;
    try {
      hits = await searchPlaces(wanted, browserServices);
    } catch (reason) {
      console.warn('Ortssuche fehlgeschlagen', reason);
      searchError = reason instanceof GeoLoadError ? 'Die Ortssuche antwortet nicht. Die Karte lässt sich auch von Hand verschieben.' : 'Die Suche hat nicht geklappt.';
    } finally {
      searching = false;
    }
  }

  function goTo(hit: SearchHit): void {
    // Der Ort füllt den Rahmen mit etwas Umland.
    const metersPerField = hit.size
      ? Math.max(hit.size.width / board.width, hit.size.height / board.height) * HEX_MM * 1.15
      : 1000;
    found = { name: hit.name, lat: hit.lat, lon: hit.lon };
    hits = null;
    surface.focus();
    steer((camera, now) => camera.show({ lat: hit.lat, lon: hit.lon, metersPerField }, now));
  }

  // ---------- Übernehmen und Abbrechen ----------

  /** Titel: der gesuchte Ort, wenn er im Rahmen liegt, sonst der bisherige, solange die Gegend dieselbe ist. */
  function titleFor(frame: Frame): string {
    const projection = projectionOf(frame);
    const inside = ({ lat, lon }: { lat: number; lon: number }) => {
      const { x, y } = toMm(projection, lonLatToWorld(lon, lat));
      return x >= 0 && y >= 0 && x <= board.width && y <= board.height;
    };
    if (found && inside(found)) return found.name;
    const old = editor.plan;
    return old.geo && inside(old.geo) ? old.title : '';
  }

  function apply(): void {
    const made = session?.current;
    if (!made) return;
    const replaced = editor.handWork;
    const frame = frameAt(made.excerpt.lattice, made.excerpt.corner, cols, rows);
    editor.replace({ ...made.plan, title: titleFor(frame) }, 'Ausschnitt übernehmen');
    editor.markPristine();
    editor.filePlan = null;
    const note = made.notes[0] ? ` ${made.notes[0]}` : '';
    editor.notify(
      replaced
        ? `Ausschnitt übernommen. Dein bearbeiteter Plan liegt unter „Datei“ > „Frühere Pläne“, Strg + Z holt ihn zurück.${note}`
        : `Ausschnitt übernommen: ${summary}.${note}`,
    );
    dialog.close();
  }

  function accept(): void {
    if (!session) return;
    if (session.current) apply();
    else if (status !== 'error') taking = true;
  }

  $effect(() => {
    if (!taking) return;
    if (status === 'ready') untrack(apply);
    else if (status === 'error') taking = false;
  });

  // ---------- Tastatur ----------

  function onkeydown(event: KeyboardEvent): void {
    // Die Tasten gehören dem Kartenmodus; der Editor dahinter hört nicht mit.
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
    // Zwei Reihen, damit man wieder genau auf Feldern landet.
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
  aria-label="Karte verschieben"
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
  <!-- Die Fläche wird mit Zeiger und Tasten bedient. -->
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
        <p class="card hits alert error" role="alert"><Icon name="error" /><span>{searchError}</span></p>
      {/if}
    </div>
    <span></span>
  </header>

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
      <!-- Die Leiste ist immer gleich hoch: Wüchse sie mit einer Meldung, spränge der Rahmen. -->
      <div class="info">
        <div class="readout">
          <p class="scale tabular" data-testid="massstab" hidden={status === 'error'}>
            {#if scale}<b>{scale.field}</b> <span class="note">{scale.area}</span>{/if}
          </p>
          <p class={['state', { problem: status === 'error' }]} role="status" data-testid="kartenstatus">
            {#if status === 'error'}
              <Icon name="error" /><span>{session?.problem}</span>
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
        {#if handWork}
          <p class="alert warning" data-testid="handarbeit">
            <Icon name="warning" /><span>Dein Plan ist bearbeitet. Übernehmen ersetzt ihn, Strg + Z holt ihn zurück.</span>
          </p>
        {/if}
      </div>
      <button
        type="button"
        class="primary accept"
        title={status === 'error' ? 'Die Kartendaten noch einmal laden' : 'Diesen Ausschnitt als Plan übernehmen (Eingabetaste)'}
        onclick={() => (status === 'error' ? session?.retry() : accept())}
      >
        {status === 'error' ? 'Erneut versuchen' : taking ? 'Plan wird fertig …' : 'Ausschnitt übernehmen'}
      </button>
    </div>
    <!-- Kurz in der Ecke; alles Weitere, etwa zu den Höhen, auf Klick. -->
    <div class="credits">
      <ul class="card sources" id="quellenliste" data-testid="quellen" hidden={!showSources}>
        {#each sources as source (source)}<li>{source}</li>{/each}
      </ul>
      <p>
        {MAP_SOURCE} ·
        <button type="button" aria-expanded={showSources} aria-controls="quellenliste" onclick={() => (showSources = !showSources)}>
          Alle Quellen
        </button>
      </p>
    </div>
  </footer>
</dialog>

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
  header {
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    display: grid;
    grid-template-columns: minmax(max-content, 1fr) minmax(0, 36rem) minmax(0, 1fr);
    gap: var(--s3);
    padding: var(--s2);
    pointer-events: none;
  }
  header > *,
  footer > * {
    pointer-events: auto;
  }
  .cancel {
    justify-self: start;
    align-self: start;
    min-height: 2.75rem;
    padding: 0 var(--s4);
    border-radius: 99px;
  }
  .search {
    position: relative;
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
  /* Den Fokus zeigt die ganze Pille, nicht ein Kasten darin. */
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
    left: var(--s2);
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
    right: 0;
    bottom: 0;
    left: 0;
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
  .state :global(svg) {
    flex: none;
  }
  /* Eine Fehlermeldung bekommt den Platz beider Zeilen. */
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
  /* Neben der Karte unten ist in breiten Fenstern Platz; dann kostet die Zeile keine Höhe. */
  @media (min-width: 90rem) {
    .credits {
      position: absolute;
      right: var(--s2);
      bottom: var(--s2);
    }
  }
</style>
