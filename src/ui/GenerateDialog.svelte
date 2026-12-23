<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { boardSize, DEFAULT_COLS, DEFAULT_ROWS, HEX_MM, type Point } from '../core/hex.ts';
  import { MAX_COLS, MAX_ROWS, MIN_SIZE } from '../core/plan.ts';
  import { countriesIn } from '../geo/borders.ts';
  import { generatePlan, type Generated } from '../geo/generate/index.ts';
  import { DEFAULT_OPTIONS, type GenerateOptions, type GeoData } from '../geo/generate/types.ts';
  import { readLands, type Lands } from '../geo/live/lands.ts';
  import { addSettlements, GeoLoadError, loadGeoData } from '../geo/load.ts';
  import { lonLatToWorld, parallelLength, worldToLonLat, type Frame } from '../geo/mercator.ts';
  import { searchPlaces, type SearchHit } from '../geo/search.ts';
  import { planSources, SEARCH_SOURCE } from '../geo/sources.ts';
  import { buildScene } from '../render/scene.ts';
  import { shapesToSvg } from '../render/svg.ts';
  import type { MapLibre } from './basemap.ts';
  import { browserServices, loadAtlas } from './browser-services.ts';
  import Dialog from './Dialog.svelte';
  import type { Editor } from './editor.svelte.ts';
  import Icon from './Icon.svelte';

  interface Props {
    editor: Editor;
    /** Ort, nach dem gleich beim Öffnen gesucht wird. */
    place?: string;
    onclose: () => void;
  }
  let { editor, place = '', onclose }: Props = $props();

  const MIN_FIELD = 100;
  const MAX_FIELD = 100_000;
  /** Freier Rand um den Rahmen in Bildpunkten. */
  const FRAME_GAP = 26;

  // Ausschnitt: beginnt beim Ort des aktuellen Plans, sonst mit Deutschland.
  // svelte-ignore state_referenced_locally
  const start = editor.plan.geo ?? { lat: 51.2, lon: 10.3, metersPerField: 38_000 };
  let center = $state.raw<Point>(lonLatToWorld(start.lon, start.lat));
  let metersPerField = $state(start.metersPerField);
  let cols = $state<number | null>(DEFAULT_COLS);
  let rows = $state<number | null>(DEFAULT_ROWS);

  let title = $state('');
  let hills = $state(DEFAULT_OPTIONS.hillDensity);
  let rivers = $state(DEFAULT_OPTIONS.riverDensity);
  let numbers = $state(DEFAULT_OPTIONS.numbers);
  let dots = $state(DEFAULT_OPTIONS.dots);
  let abroad = $state(false);
  let neighbours = $state<GenerateOptions['neighbours']>('cities');
  let home = $state<string[]>([]);
  let lands = $state.raw<Lands | null>(null);

  let query = $state(untrack(() => place));
  let hits = $state.raw<SearchHit[] | null>(null);
  let searching = $state(false);
  let error = $state('');
  let progress = $state<number | null>(null);
  let controller: AbortController | null = null;

  /** Geladene Daten; solange sie da sind, ist der Ausschnitt fest und die Regler wirken sofort. */
  let data = $state.raw<{ frame: Frame; geo: GeoData } | null>(null);
  let result = $state.raw<Generated | null>(null);
  /** Durchscheinen der echten Karte in der Vorschau, 0..1. */
  let see = $state(0);

  let box: HTMLDivElement;
  let boxWidth = $state(0);
  let boxHeight = $state(0);
  let map = $state.raw<MapLibre | null>(null);
  let mapProblem = $state('');

  const valid = (n: number | null, max: number): n is number =>
    n !== null && Number.isInteger(n) && n >= MIN_SIZE && n <= max;
  const sizeOk = $derived(valid(cols, MAX_COLS) && valid(rows, MAX_ROWS));
  const board = $derived(
    sizeOk ? boardSize(cols!, rows!) : boardSize(DEFAULT_COLS, DEFAULT_ROWS),
  );
  /** Bildpunkte je Planmillimeter: Der Rahmen füllt die Kartenfläche. */
  const pxPerMm = $derived(
    Math.max(
      0.1,
      Math.min((boxWidth - 2 * FRAME_GAP) / board.width, (boxHeight - 2 * FRAME_GAP) / board.height),
    ),
  );
  const frame = $derived.by((): Frame => {
    const { lat, lon } = worldToLonLat(center);
    return { lat, lon, metersPerField, cols: cols ?? DEFAULT_COLS, rows: rows ?? DEFAULT_ROWS };
  });
  const scaleOk = $derived(metersPerField >= MIN_FIELD && metersPerField <= MAX_FIELD);
  const countries = $derived(abroad && lands ? countriesIn(lands, frame) : []);
  /** Zur Wahl steht nur, was den Ausschnitt berührt. */
  const choices = $derived(countries.filter((c) => c.polygons.length > 0));
  const chosen = $derived(home.filter((id) => choices.some((c) => c.id === id)));
  const ready = $derived(sizeOk && scaleOk && (!abroad || chosen.length > 0));
  const preview = $derived(result && shapesToSvg(buildScene(result.plan)));

  const length = (meters: number): string =>
    meters >= 1000
      ? `${(meters / 1000).toLocaleString('de-DE', { maximumFractionDigits: meters < 10_000 ? 1 : 0 })} km`
      : `${Math.round(meters)} m`;

  onMount(() => {
    if (place) void find();
    let gone = false;
    let created: MapLibre | null = null;
    void (async () => {
      try {
        const { createBasemap, getMapView, setMapView } = await import('./basemap.ts');
        if (gone) return;
        created = createBasemap(box, {
          interactive: true,
          onError: () => (mapProblem = 'Teile der Karte ließen sich nicht laden.'),
        });
        created.on('move', () => {
          if (!syncing) readView(getMapView(created!));
        });
        setView = setMapView;
        map = created;
      } catch (reason) {
        console.warn('Karte nicht verfügbar', reason);
        mapProblem = 'Dieser Browser kann die echte Karte nicht zeigen. Suchen und Generieren gehen trotzdem.';
      }
    })();
    return () => {
      gone = true;
      controller?.abort();
      created?.remove();
    };
  });

  function readView(view: { center: Point; worldPerPixel: number }): void {
    center = view.center;
    const { lat } = worldToLonLat(view.center);
    metersPerField = view.worldPerPixel * pxPerMm * HEX_MM * parallelLength(lat);
  }

  // Karte folgt dem Zustand: nach Suche, Größenänderung und beim Start.
  let setView: typeof import('./basemap.ts').setMapView;
  /** Zählt hoch, wenn die Karte an eine neue Stelle springen soll. */
  let jump = $state(0);
  let shown = '';
  /** Eigene Sprünge stehen schon im Zustand und werden nicht zurückgelesen. */
  let syncing = false;
  $effect(() => {
    if (!map || boxWidth === 0) return;
    const { lat } = worldToLonLat(center);
    const worldPerPixel = metersPerField / HEX_MM / parallelLength(lat) / pxPerMm;
    const target = `${boxWidth},${boxHeight},${pxPerMm},${jump}`;
    if (target === shown) return;
    shown = target;
    syncing = true;
    map.resize();
    setView(map, center, worldPerPixel);
    syncing = false;
  });

  // In der Vorschau steht der Ausschnitt fest.
  $effect(() => {
    if (!map) return;
    const handlers = [map.dragPan, map.scrollZoom, map.doubleClickZoom, map.touchZoomRotate, map.keyboard, map.boxZoom];
    for (const handler of handlers) data || progress !== null ? handler.disable() : handler.enable();
  });

  function search(event: SubmitEvent): void {
    event.preventDefault();
    void find();
  }

  async function find(): Promise<void> {
    if (!query.trim() || searching) return;
    searching = true;
    error = '';
    hits = null;
    try {
      hits = await searchPlaces(query.trim(), browserServices);
    } catch (reason) {
      error = message(reason);
    } finally {
      searching = false;
    }
  }

  function goTo(hit: SearchHit): void {
    center = lonLatToWorld(hit.lon, hit.lat);
    if (hit.size) {
      // Der Ort füllt den Rahmen mit etwas Umland.
      const across = Math.max(hit.size.width / board.width, hit.size.height / board.height) * HEX_MM;
      metersPerField = Math.max(MIN_FIELD, Math.min(MAX_FIELD, across * 1.15));
    } else metersPerField = 1000;
    title = hit.name;
    hits = null;
    jump++;
  }

  async function load(): Promise<void> {
    const wanted = frame;
    error = '';
    progress = 0;
    const current = (controller = new AbortController());
    try {
      const geo = await loadGeoData(wanted, browserServices, {
        signal: current.signal,
        countries,
        home: abroad ? chosen : null,
        onProgress: (value) => {
          if (controller === current) progress = value;
        },
      });
      data = { frame: wanted, geo };
    } catch (reason) {
      if (!current.signal.aborted) error = message(reason);
      // Nach einem Fehler laufen sonst die übrigen Anfragen weiter.
      current.abort();
    } finally {
      progress = null;
      controller = null;
    }
  }

  // Neu berechnen, sobald Daten da sind oder ein Regler sich ändert; kurz warten, solange er sich bewegt.
  $effect(() => {
    if (!data || (abroad && chosen.length === 0)) return;
    const { geo, frame: used } = data;
    const options = {
      ...DEFAULT_OPTIONS,
      hillDensity: hills,
      riverDensity: rivers,
      numbers,
      dots,
      home: abroad ? chosen : null,
      neighbours,
    };
    const borders = abroad ? countries : [];
    const timer = setTimeout(
      () => {
        try {
          const made = generatePlan({ ...geo, countries: borders }, options);
          const { lat, lon, metersPerField } = used;
          result = {
            ...made,
            plan: {
              ...made.plan,
              geo: { lat, lon, metersPerField },
              sources: planSources(used, {
                elevation: geo.elevation !== null,
                borders: borders.length > 0,
              }),
            },
          };
        } catch (reason) {
          console.warn('Plan nicht erzeugt', reason);
          error = 'Aus diesem Ausschnitt ließ sich kein Plan erzeugen. Bitte einen anderen wählen.';
          back();
        }
      },
      untrack(() => result) ? 150 : 0,
    );
    return () => clearTimeout(timer);
  });

  // Andere Heimatländer in der Vorschau: Dort fehlen womöglich Orte, dann weitere nachladen.
  $effect(() => {
    if (!abroad || chosen.length === 0 || progress !== null) return;
    const [home, borders] = [chosen, countries];
    const now = untrack(() => data);
    if (!now) return;
    const current = new AbortController();
    addSettlements(now.frame, { ...now.geo, countries: borders }, browserServices, { signal: current.signal, home })
      .then((geo) => {
        if (current.signal.aborted || data !== now) return;
        if (geo.settlements.length > now.geo.settlements.length) data = { frame: now.frame, geo };
      })
      // Der Plan steht schon, ihm fehlen nur Orte; das sagt der Hinweis unter dem Ergebnis.
      .catch((reason: unknown) => {
        if (!current.signal.aborted) console.warn('Weitere Orte nicht geladen', reason);
      });
    return () => current.abort();
  });

  function back(): void {
    data = null;
    result = null;
  }

  function apply(): void {
    if (!result) return;
    editor.replace({ ...result.plan, title: title.trim() }, 'Plan generieren');
    editor.markPristine();
    editor.filePlan = null;
    editor.notify('Dein Plan ist da. Du kannst jetzt alles von Hand ändern.');
    onclose();
  }

  async function toggleAbroad(): Promise<void> {
    if (!abroad || lands) return;
    try {
      lands = readLands(await loadAtlas());
    } catch (reason) {
      error = message(reason);
      abroad = false;
    }
  }

  const message = (reason: unknown): string => {
    console.warn('Abruf fehlgeschlagen', reason);
    return reason instanceof GeoLoadError ? reason.message : 'Das hat nicht geklappt. Bitte erneut versuchen.';
  };
</script>

<Dialog title="Aus echter Landschaft generieren" width="92rem" {onclose}>
  <div class="columns">
    <div class="settings">
      {#if !data}
        <form class="search" onsubmit={search}>
          <label for="ortssuche">Ort suchen</label>
          <div>
            <input id="ortssuche" type="text" bind:value={query} autocomplete="off" placeholder="z. B. Hamburg" />
            <button type="submit" disabled={searching || !query.trim()}
              ><Icon name="search" /> {searching ? 'Sucht …' : 'Suchen'}</button
            >
          </div>
        </form>
        {#if hits}
          <ul class="hits" aria-label="Treffer">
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
        {/if}
      {/if}

      <label>Titel <input type="text" bind:value={title} maxlength="60" autocomplete="off" /></label>
      <div class="pair">
        <label>
          Spalten <input type="number" bind:value={cols} min={MIN_SIZE} max={MAX_COLS} disabled={!!data || progress !== null} />
        </label>
        <label>
          Zeilen <input type="number" bind:value={rows} min={MIN_SIZE} max={MAX_ROWS} disabled={!!data || progress !== null} />
        </label>
      </div>
      {#if !sizeOk}
        <p class="alert error">
          <Icon name="error" />
          <span>Möglich sind {MIN_SIZE} bis {MAX_COLS} Spalten und {MIN_SIZE} bis {MAX_ROWS} Zeilen.</span>
        </p>
      {/if}

      <label class="slider" title="100 % ist die übliche Menge. Flache Gegenden haben kaum Hügel, Gebirge viele.">
        <span>Hügel <b>{hills === 0 ? 'keine' : `${Math.round(hills * 100)} %`}</b></span>
        <input type="range" min="0" max="2" step="0.25" bind:value={hills} />
      </label>
      <label class="slider">
        <span>Flüsse <b>{rivers === 0 ? 'keine' : `${Math.round(rivers * 100)} %`}</b></span>
        <input type="range" min="0" max="2" step="0.25" bind:value={rivers} />
      </label>
      <label class="slider" title="Jeder Ort bekommt eine Nummer, große Städte zwei oder drei">
        <span>Ortsnummern <b>{numbers}</b></span>
        <input type="range" min="6" max="36" bind:value={numbers} />
      </label>

      <label class="check" title="Städte ohne Nummer, nur zur Orientierung">
        <input type="checkbox" bind:checked={dots} /> Weitere Städte als rote Punkte
      </label>
      <label class="check">
        <input type="checkbox" bind:checked={abroad} onchange={toggleAbroad} /> Ausland abgrenzen
      </label>
      {#if abroad}
        <fieldset>
          <legend>Welche Länder gehören zum Spielfeld?</legend>
          {#each choices as country (country.id)}
            <label class="check"><input type="checkbox" value={country.id} bind:group={home} /> {country.name}</label>
          {:else}
            <p class="note">{lands ? 'In diesem Ausschnitt liegt kein Land.' : 'Lädt Ländergrenzen …'}</p>
          {/each}
        </fieldset>
        <fieldset>
          <legend>Sonderziele an der Grenze</legend>
          <label class="check">
            <input type="radio" value="cities" bind:group={neighbours} /> Wichtige Städte der Nachbarländer
          </label>
          <label class="check">
            <input type="radio" value="countries" bind:group={neighbours} /> Nachbarländer selbst
          </label>
        </fieldset>
        <p class="note">Grenzen nach Natural Earth, faktischer Stand. Jedes Feld lässt sich später ändern.</p>
      {/if}

      <div class="actions">
        {#if error}<p class="alert error" role="alert"><Icon name="error" /><span>{error}</span></p>{/if}
        {#if result}
          <p data-testid="ergebnis">
            {result.stats.towns} Orte mit {result.stats.numbers} Nummern, {result.stats.specials} Sonderziele, {result.stats.ferries}
            {result.stats.ferries === 1 ? 'Fähre' : 'Fähren'}, {Math.round(result.stats.hillShare * 100)} % Hügel
          </p>
          {#each result.notes as note (note)}
            <p class="alert warning"><Icon name="warning" /><span>{note}</span></p>
          {/each}
          <button type="button" class="primary" onclick={apply} disabled={abroad && chosen.length === 0}>In den Editor übernehmen</button>
          <button type="button" onclick={back}>Anderer Ausschnitt</button>
        {:else if progress !== null || data}
          <p role="status">{data ? 'Plan wird gezeichnet …' : 'Kartendaten werden geladen …'}</p>
          <progress value={data ? 1 : progress} aria-label="Kartendaten laden"></progress>
          <button type="button" onclick={() => (data ? back() : controller?.abort())}>Abbrechen</button>
        {:else}
          {#if abroad && lands && chosen.length === 0}
            <p class="note">Wähle mindestens ein Land.</p>
          {/if}
          <button type="button" class="primary" onclick={load} disabled={!ready}>Plan generieren</button>
        {/if}
      </div>
    </div>

    <div class="stage">
      <div class="map" bind:clientWidth={boxWidth} bind:clientHeight={boxHeight}>
        <div class="basemap" bind:this={box}></div>
        <div
          class={{ frame: true, choosing: !result }}
          data-testid="rahmen"
          style:width="{board.width * pxPerMm}px"
          style:height="{board.height * pxPerMm}px"
        >
          {#if result && preview}
            <svg viewBox="0 0 {board.width} {board.height}" style:opacity={1 - see} data-testid="vorschau" role="img" aria-label="Vorschau des Plans">
              {@html preview}
            </svg>
          {/if}
        </div>
      </div>
      <div class="below">
        {#if result}
          <label class="see">Echte Karte <input type="range" min="0" max="1" step="0.05" bind:value={see} /></label>
          <span class="note">Der bisherige Plan bleibt unter „Datei“ > „Frühere Pläne“ erhalten.</span>
        {:else if scaleOk}
          <span data-testid="massstab">
            {data || progress !== null ? '' : 'Karte ziehen und zoomen, bis der Rahmen passt.'}
            Ein Feld ist {length(metersPerField)} breit, der Plan zeigt {length((board.width / HEX_MM) * metersPerField)} ×
            {length((board.height / HEX_MM) * metersPerField)}.
          </span>
        {:else}
          <span class="alert error">
            <Icon name="error" />
            <span>
              Ein Feld wäre {length(metersPerField)} breit. Möglich sind 100 m bis 100 km: bitte {metersPerField > MAX_FIELD
                ? 'hineinzoomen'
                : 'herauszoomen'}.
            </span>
          </span>
        {/if}
        {#if mapProblem}<span class="alert warning"><Icon name="warning" /><span>{mapProblem}</span></span>{/if}
        <small>{SEARCH_SOURCE}</small>
      </div>
    </div>
  </div>
</Dialog>

<style>
  .columns {
    display: grid;
    grid-template-columns: 17rem minmax(0, 1fr);
    gap: var(--s4);
  }
  /* So hoch wie die Karte daneben, der Rest lässt sich rollen. */
  .settings {
    display: flex;
    flex-direction: column;
    gap: var(--s3);
    height: 0;
    min-height: 100%;
    padding: 0 var(--s2) 0 2px;
    overflow-y: auto;
  }
  .settings > :global(*) {
    flex: none;
  }
  label:not(.check, .see) > input,
  .search input {
    display: block;
    width: 100%;
    margin-top: var(--s1);
  }
  .search div {
    display: flex;
    align-items: end;
    gap: var(--s1);
  }
  .search input {
    min-width: 0;
  }
  .search button {
    padding: 0 var(--s2);
  }
  .hits {
    border: 1px solid var(--line);
    background: var(--paper);
  }
  .hits li + li {
    border-top: 1px solid var(--line);
  }
  .hits button {
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
    width: 100%;
    padding: var(--s1) var(--s2);
    border-radius: 0;
    text-align: left;
    white-space: normal;
  }
  .hits button:focus-visible {
    outline-offset: -2px;
  }
  .hits .note {
    padding: var(--s2);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--s3);
  }
  .slider span {
    display: flex;
    justify-content: space-between;
  }
  .slider b {
    font-variant-numeric: tabular-nums;
  }
  .check {
    display: flex;
    gap: var(--s2);
  }
  fieldset {
    display: grid;
    gap: var(--s1);
  }
  legend {
    margin-bottom: var(--s1);
    font-size: var(--text-s);
    color: var(--muted);
  }
  /* Bleibt sichtbar, auch wenn die Einstellungen länger sind als das Fenster. */
  .actions {
    position: sticky;
    bottom: 0;
    display: grid;
    gap: var(--s2);
    margin-top: auto;
    padding: var(--s3) 0 var(--s1);
    border-top: 1px solid var(--line);
    background: var(--bar);
  }
  .stage {
    min-width: 0;
  }
  .map {
    position: relative;
    height: min(52rem, calc(100vh - 10.5rem));
    overflow: hidden;
    background: var(--desk);
  }
  .basemap {
    position: absolute;
    inset: 0;
    font-size: var(--text-s);
  }
  .frame {
    position: absolute;
    top: 50%;
    left: 50%;
    outline: 1px solid var(--ink);
    /* Außerhalb des Rahmens abgedunkelt. */
    box-shadow: 0 0 0 200rem var(--shade);
    pointer-events: none;
    transform: translate(-50%, -50%);
  }
  .frame.choosing {
    border: 2px solid var(--paper);
    outline: 3px solid var(--accent);
  }
  .frame svg {
    display: block;
    width: 100%;
    height: 100%;
    font-family: 'Fira Sans', sans-serif;
    font-kerning: none;
    font-variant-ligatures: none;
  }
  .below {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s1) var(--s4);
    min-height: 2.25rem;
    padding-top: var(--s2);
  }
  .below small {
    margin-left: auto;
  }
  .see {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  @media (max-width: 860px) {
    .columns {
      grid-template-columns: minmax(0, 1fr);
    }
    .settings {
      height: auto;
    }
    .map {
      height: 24rem;
    }
  }
</style>
