<script lang="ts">
  import { untrack } from 'svelte';
  import {
    boardSize,
    edgeVertices,
    fieldAt,
    fieldCenter,
    fieldKey,
    fieldVertices,
    HEX_RADIUS,
    parseField,
    vertexPoint,
    type FieldKey,
    type Point,
  } from '../core/hex.ts';
  import { placeAt } from '../core/plan.ts';
  import { surfaceAt, visibleOutline } from '../core/rim.ts';
  import { buildScene, ferryPoints } from '../render/scene.ts';
  import { COLOR_STYLE } from '../render/style.ts';
  import { shapesToSvg } from '../render/svg.ts';
  import Basemap from './Basemap.svelte';
  import type { Editor } from './editor.svelte.ts';
  import PlaceCard from './PlaceCard.svelte';
  import { startDrag } from './pointer.ts';
  import { aimsAtPoint, previewField, previewPoint, type Preview } from './preview.ts';
  import type { Anchor, Insets } from './shell.ts';
  import { spreadFactor, wheelSource, type WheelSource } from './wheel.ts';

  interface Props {
    editor: Editor;
    /** What bars and properties area can cover on each side. It stays free when fitting. */
    inset: Insets;
    /** Free table around the paper in pixels. */
    margin?: number | undefined;
    /** What an open list on the right covers in addition. A jump to a place avoids it. */
    cover?: number | undefined;
    /** Field under the pointer, for the status line. */
    hoverField: FieldKey | null;
    /** What a click would hit. */
    preview: Preview | null;
    zoom: number;
    /** Where the selection is on the screen, for properties right next to it. */
    anchor?: Anchor | null;
  }
  let {
    editor,
    inset,
    margin = 16,
    cover = 0,
    hoverField = $bindable(),
    preview = $bindable(),
    zoom = $bindable(),
    anchor = $bindable(null),
  }: Props = $props();

  /** Pixels per millimetre in CSS (96 dpi). */
  const CSS_MM = 96 / 25.4;
  /** White paper margin around the plan in millimetres. */
  const PAPER = 5;

  let svg: SVGSVGElement;
  let card = $state<ReturnType<typeof PlaceCard>>();
  let width = $state(0);
  let height = $state(0);
  /** Top left corner of the view in mm and pixels per mm. */
  let view = $state.raw({ x: 0, y: 0, scale: 3 });
  let pointer = $state.raw<Point | null>(null);
  let panning = $state(false);
  let spaceHeld = $state(false);
  let shiftHeld = $state(false);
  let dragging = $state(false);

  const scene = $derived(shapesToSvg(buildScene(editor.plan, { showBroken: true })));
  const board = $derived(boardSize(editor.plan.cols, editor.plan.rows));

  $effect(() => {
    zoom = view.scale / CSS_MM;
  });

  function clampScale(scale: number): number {
    const least = Math.min(fitScale(), 1);
    return Math.max(least * 0.5, Math.min(40, scale));
  }
  const fitScale = () =>
    Math.max(
      0.2,
      Math.min(
        (width - inset.left - inset.right - 2 * margin) / (board.width + 2 * PAPER),
        (height - inset.top - inset.bottom - 2 * margin) / (board.height + 2 * PAPER),
      ),
    );

  /** Always keeps a piece of the plan in the picture. */
  function setView(x: number, y: number, scale: number): void {
    const w = width / scale;
    const h = height / scale;
    const keep = 60 / scale;
    view = {
      x: Math.max(keep - w, Math.min(board.width - keep, x)),
      y: Math.max(keep - h, Math.min(board.height - keep, y)),
      scale,
    };
  }

  /** The fitted view, as long as nobody has changed it. */
  let fittedView: typeof view | null = null;

  /** Centred, but only as far towards the edge that bars and properties cover nothing. */
  const settle = (space: number, paper: number, before: number, after: number): number =>
    Math.max(before + margin, Math.min((space - paper) / 2, space - after - margin - paper));

  export function fit(): void {
    const scale = fitScale();
    const left = settle(width, (board.width + 2 * PAPER) * scale, inset.left, inset.right);
    const top = settle(height, (board.height + 2 * PAPER) * scale, inset.top, inset.bottom);
    setView(-PAPER - left / scale, -PAPER - top / scale, scale);
    fittedView = view;
  }

  export function zoomBy(factor: number, at: Point = { x: width / 2, y: height / 2 }): void {
    const scale = clampScale(view.scale * factor);
    setView(
      view.x + at.x / view.scale - at.x / scale,
      view.y + at.y / view.scale - at.y / scale,
      scale,
    );
  }

  export function panBy(dx: number, dy: number): void {
    setView(view.x + dx / view.scale, view.y + dy / view.scale, view.scale);
  }

  // Fit at start, on request and when window or bars change, as long as the view still fits.
  let fitSeen = 0;
  $effect(() => {
    if (width === 0 || height === 0) return;
    const wanted = editor.fitRequest;
    void inset;
    untrack(() => {
      if (fittedView !== null && fittedView !== view && fitSeen === wanted) return;
      fitSeen = wanted;
      fit();
    });
  });

  $effect(() => {
    const target = editor.reveal;
    if (!target) return;
    const { col, row } = parseField(target.field);
    const c = fieldCenter(col, row);
    const [px, py] = [(c.x - view.x) * view.scale, (c.y - view.y) * view.scale];
    const [right, bottom] = [width - Math.max(inset.right, cover), height - inset.bottom];
    if (px < inset.left + 40 || py < inset.top + 40 || px > right - 40 || py > bottom - 40) {
      setView(
        c.x - (inset.left + right) / view.scale / 2,
        c.y - (inset.top + bottom) / view.scale / 2,
        view.scale,
      );
    }
    editor.reveal = null;
  });

  function toMap(event: MouseEvent): Point {
    const box = svg.getBoundingClientRect();
    return {
      x: view.x + (event.clientX - box.left) / view.scale,
      y: view.y + (event.clientY - box.top) / view.scale,
    };
  }

  let drag: ReturnType<typeof startDrag> = null;
  let panFrom: { x: number; y: number; view: Point } | null = null;

  function onpointerdown(event: PointerEvent): void {
    card?.close();
    if (event.button > 2 || drag || panFrom) return;
    // Take over an open name field first.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    event.preventDefault();
    svg.setPointerCapture(event.pointerId);
    pointer = toMap(event);
    if (event.button === 0 && !spaceHeld) {
      drag = startDrag(editor, pointer, event.shiftKey || event.altKey);
    }
    dragging = drag !== null;
    if (!drag) {
      panFrom = { x: event.clientX, y: event.clientY, view: { x: view.x, y: view.y } };
      panning = true;
    }
  }

  function onpointermove(event: PointerEvent): void {
    if (panFrom) {
      setView(
        panFrom.view.x - (event.clientX - panFrom.x) / view.scale,
        panFrom.view.y - (event.clientY - panFrom.y) / view.scale,
        view.scale,
      );
      return;
    }
    pointer = toMap(event);
    shiftHeld = event.shiftKey || event.altKey;
    const { col, row } = fieldAt(pointer);
    hoverField = surfaceAt(editor.plan, col, row) ? fieldKey(col, row) : null;
    drag?.move(pointer);
    // A finger does not rest over a place, and nothing opens while something is held.
    if (!drag && event.pointerType !== 'touch') {
      const place = hoverField ? placeAt(editor.plan, hoverField) : undefined;
      card?.move(place ?? null, { x: event.clientX, y: event.clientY });
    }
  }

  function onpointerup(): void {
    panFrom = null;
    panning = false;
    dragging = false;
    drag?.end();
    drag = null;
  }

  function onpointerleave(): void {
    if (drag) return;
    pointer = null;
    hoverField = null;
    card?.move(null);
  }

  let wheel: WheelSource = { mouse: false, time: 0 };

  /** The mouse wheel zooms, swiping on the trackpad pans, pinching (Ctrl + wheel) zooms. */
  function onwheel(event: WheelEvent): void {
    event.preventDefault();
    card?.close();
    const box = svg.getBoundingClientRect();
    const at = { x: event.clientX - box.left, y: event.clientY - box.top };
    wheel = wheelSource(event, event.timeStamp, wheel);
    if (event.ctrlKey || event.metaKey) {
      zoomBy(spreadFactor(event.deltaY), at);
    } else if (wheel.mouse && !event.shiftKey) {
      zoomBy(event.deltaY < 0 ? 1.18 : 1 / 1.18, at);
    } else if (event.shiftKey && event.deltaX === 0) {
      panBy(event.deltaY, 0);
    } else {
      panBy(event.deltaX, event.deltaY);
    }
  }

  // As a non-passive listener, otherwise the browser zooms the whole page along.
  $effect(() => {
    svg.addEventListener('wheel', onwheel, { passive: false });
    return () => svg.removeEventListener('wheel', onwheel);
  });

  const typing = () => document.activeElement?.matches('input, select, textarea, dialog *') ?? false;

  function onkeydown(event: KeyboardEvent): void {
    // If the pointer is not over the map, the space bar triggers the selected button as usual.
    const onButton = !pointer && document.activeElement?.matches('button, summary');
    if (event.key === ' ' && !typing() && !onButton) {
      event.preventDefault();
      spaceHeld = true;
    }
    if (event.key === 'Shift') shiftHeld = true;
    if (event.key === 'Escape' && drag) {
      drag = null;
      dragging = false;
      editor.cancelStroke();
    }
  }
  function onkeyup(event: KeyboardEvent): void {
    if (event.key === ' ') spaceHeld = false;
    if (event.key === 'Shift') shiftHeld = false;
  }

  // Keys that move or zoom the map take the card along no further.
  $effect(() => {
    void view;
    untrack(() => card?.close());
  });

  /** Where a field is in pixels of the map. */
  function locate(col: number, row: number) {
    const c = fieldCenter(col, row);
    return { x: (c.x - view.x) * view.scale, y: (c.y - view.y) * view.scale, reach: HEX_RADIUS * view.scale };
  }

  const outline = (key: FieldKey): string =>
    visibleOutline(editor.plan.cols, editor.plan.rows, parseField(key))
      .map((p) => `${p.x},${p.y}`)
      .join(' ');

  $effect(() => {
    // During a drag the map itself shows the result; only brush and eraser keep aiming.
    const steady = !dragging || editor.tool === 'brush' || editor.tool === 'eraser';
    if (panning || spaceHeld || !steady) preview = null;
    else if (aimsAtPoint(editor.tool)) preview = pointer && previewPoint(editor, pointer, shiftHeld);
    else preview = hoverField ? previewField(editor, hoverField) : null;
  });

  const line = (points: readonly Point[]): string => points.map((p) => `${p.x},${p.y}`).join(' ');
  /** Open lines of the preview: an edge or the path of a ferry. */
  const previewLines = $derived(
    [preview?.edge && edgeVertices(preview.edge).map(vertexPoint), preview?.route]
      .filter((points) => !!points)
      .map(line),
  );

  const center = (key: FieldKey): Point => {
    const { col, row } = parseField(key);
    return fieldCenter(col, row);
  };

  /** Line to the pointer while no path is settled yet for the new ferry. */
  const lead = $derived(
    editor.ferryStart && pointer && !preview?.route ? line([center(editor.ferryStart), pointer]) : null,
  );

  // Selection: outline with handles at the vertices, so that it resembles no place ring and no border.
  const selectedField = $derived(editor.selectedPlace?.field ?? editor.ferryStart);
  const selectedRoute = $derived(editor.selectedFerry && ferryPoints(editor.plan, editor.selectedFerry));
  const handles = $derived.by((): Point[] => {
    if (selectedRoute) return [selectedRoute[0]!, selectedRoute.at(-1)!];
    if (!selectedField) return [];
    const { col, row } = parseField(selectedField);
    return fieldVertices(col, row).map(vertexPoint);
  });
  const handleSize = $derived(7 / view.scale);

  $effect(() => {
    const at = selectedRoute
      ? selectedRoute[Math.floor(selectedRoute.length / 2)]!
      : editor.selectedPlace && center(editor.selectedPlace.field);
    anchor = at
      ? {
          x: (at.x - view.x) * view.scale,
          y: (at.y - view.y) * view.scale,
          reach: HEX_RADIUS * view.scale,
        }
      : null;
  });

  const cursor = $derived(
    panning
      ? 'grabbing'
      : spaceHeld || editor.tool === 'hand'
        ? 'grab'
        : preview?.kind === 'blocked'
          ? 'not-allowed'
          : preview?.kind === 'pick'
            ? 'pointer'
            : editor.tool === 'select'
              ? 'default'
              : 'crosshair',
  );
</script>

<svelte:window {onkeydown} {onkeyup} onblur={() => (spaceHeld = false)} />

<div
  class="canvas"
  style:--free-left="{inset.left}px"
  style:--free-bottom="{inset.bottom}px"
  bind:clientWidth={width}
  bind:clientHeight={height}
>
  <!-- Shadow of the paper; as a shadow in the SVG it would slow down panning. -->
  <div
    class="cast"
    style:width="{(board.width + 2 * PAPER) * view.scale}px"
    style:height="{(board.height + 2 * PAPER) * view.scale}px"
    style:translate="{(-PAPER - view.x) * view.scale}px {(-PAPER - view.y) * view.scale}px"
  ></div>
  {#if editor.plan.geo && editor.mapOpacity > 0}
    <Basemap
      frame={{ ...editor.plan.geo, cols: editor.plan.cols, rows: editor.plan.rows }}
      {view}
      {width}
      {height}
      onproblem={(text, detail) => editor.notify(text, 'error', detail)}
    />
  {/if}
  <!-- The map is operated with pointer and keyboard shortcuts; all places are also in the list. -->
  <svg
    bind:this={svg}
    role="application"
    aria-label="Spielplan"
    data-testid="karte"
    viewBox="{view.x} {view.y} {Math.max(1, width / view.scale)} {Math.max(1, height / view.scale)}"
    style:cursor
    {onpointerdown}
    {onpointermove}
    {onpointerup}
    onpointercancel={onpointerup}
    {onpointerleave}
    oncontextmenu={(e) => e.preventDefault()}
  >
    <g class="map" opacity={editor.plan.geo ? 1 - editor.mapOpacity : 1}>
      <rect
        class="paper"
        x={-PAPER}
        y={-PAPER}
        width={board.width + 2 * PAPER}
        height={board.height + 2 * PAPER}
      />
      {@html scene}
    </g>
    <g class="overlay">
      {#if preview}
        <g class="preview {preview.kind}" data-testid="treffer" data-art={preview.kind}>
          {#each preview.area ?? [] as field (field)}
            <polygon points={outline(field)} class="area" fill={COLOR_STYLE[editor.terrain]} />
          {/each}
          {#each preview.fields as field (field)}
            <polygon points={outline(field)} class="casing" />
          {/each}
          {#each previewLines as points (points)}<polyline {points} class="casing" />{/each}
          {#each preview.fields as field (field)}
            <polygon
              points={outline(field)}
              class="field"
              fill={preview.kind === 'paint' ? COLOR_STYLE[editor.terrain] : null}
              data-feld={field}
            />
          {/each}
          {#each previewLines as points (points)}
            <polyline {points} class="line" data-kante={preview.edge} />
          {/each}
        </g>
      {/if}
      {#if lead}<polyline points={lead} class="lead" />{/if}
      {#each [selectedField && outline(selectedField)].filter((points) => !!points) as points (points)}
        <polygon {points} class="casing" />
        <polygon {points} class="selected" />
      {/each}
      {#if selectedRoute}
        <polyline points={line(selectedRoute)} class="casing" />
        <polyline points={line(selectedRoute)} class="selected" />
      {/if}
      {#each handles as { x, y }, i (i)}
        <rect
          class="handle"
          x={x - handleSize / 2}
          y={y - handleSize / 2}
          width={handleSize}
          height={handleSize}
        />
      {/each}
    </g>
  </svg>
  <PlaceCard
    bind:this={card}
    plan={editor.plan}
    allowed={editor.tool === 'select' || editor.tool === 'hand'}
    {locate}
    {width}
    {height}
  />
</div>

<style>
  .canvas {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }
  /* The source credit of the real map must not disappear under any bar. */
  .canvas :global(.maplibregl-ctrl-bottom-left) {
    bottom: var(--free-bottom);
    left: var(--free-left);
  }
  .cast {
    position: absolute;
    top: 0;
    left: 0;
    box-shadow: var(--sheet-shadow);
  }
  .paper {
    fill: var(--paper);
  }
  svg {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
    touch-action: none;
    user-select: none;
  }
  .map {
    font-family: 'Fira Sans', sans-serif;
    font-kerning: none;
    font-variant-ligatures: none;
    pointer-events: none;
  }
  .overlay {
    fill: none;
    pointer-events: none;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  /* Stroke widths in pixels, independent of the zoom. */
  .overlay * {
    vector-effect: non-scaling-stroke;
  }
  .casing {
    stroke: var(--paper);
    stroke-width: 5;
  }
  .preview .field,
  .preview .line,
  .lead {
    stroke: var(--ink);
    stroke-width: 2;
  }
  .paint .field {
    fill-opacity: 0.7;
  }
  .area {
    fill-opacity: 0.45;
  }
  .add .line {
    stroke-width: 4;
  }
  /* Deleting: what is hit already fades. */
  .remove .field {
    fill: var(--paper);
    fill-opacity: 0.65;
  }
  .remove .field,
  .remove .line,
  .blocked .field,
  .blocked .line,
  .lead {
    stroke-dasharray: 5 5;
  }
  .remove .casing {
    stroke-width: 9;
  }
  .blocked .field,
  .blocked .line {
    stroke: var(--muted);
  }
  .selected {
    stroke: var(--select);
    stroke-width: 2.5;
  }
  .handle {
    fill: var(--paper);
    stroke: var(--select);
    stroke-width: 1.5;
  }
</style>
