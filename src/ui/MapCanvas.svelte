<script lang="ts">
  import { brushFields } from '../core/commands.ts';
  import { isShore } from '../core/ferries.ts';
  import {
    boardSize,
    edgeAt,
    edgeVertices,
    fieldAt,
    fieldCenter,
    fieldKey,
    fieldVertices,
    parseField,
    vertexPoint,
    type FieldKey,
    type Point,
  } from '../core/hex.ts';
  import { canCarryRiver, terrainAt } from '../core/plan.ts';
  import { buildScene, ferryPoints } from '../render/scene.ts';
  import { shapesToSvg } from '../render/svg.ts';
  import Basemap from './Basemap.svelte';
  import type { Editor } from './editor.svelte.ts';
  import { startDrag } from './pointer.ts';

  interface Props {
    editor: Editor;
    /** Feld unter dem Zeiger, für die Statuszeile. */
    hoverField: FieldKey | null;
    zoom: number;
  }
  let { editor, hoverField = $bindable(), zoom = $bindable() }: Props = $props();

  /** Bildpunkte je Millimeter in CSS (96 dpi). */
  const CSS_MM = 96 / 25.4;
  const MARGIN = 28;

  let svg: SVGSVGElement;
  let width = $state(0);
  let height = $state(0);
  /** Linke obere Ecke des Ausschnitts in mm und Bildpunkte je mm. */
  let view = $state.raw({ x: 0, y: 0, scale: 3 });
  let pointer = $state.raw<Point | null>(null);
  let panning = $state(false);
  let spaceHeld = $state(false);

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
      Math.min((width - 2 * MARGIN) / board.width, (height - 2 * MARGIN) / board.height),
    );

  /** Hält immer ein Stück des Plans im Bild. */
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

  export function fit(): void {
    const scale = fitScale();
    setView((board.width - width / scale) / 2, (board.height - height / scale) / 2, scale);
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

  let fitted = false;
  let fitSeen = 0;
  $effect(() => {
    if (width === 0 || height === 0) return;
    if (!fitted || fitSeen !== editor.fitRequest) {
      fitted = true;
      fitSeen = editor.fitRequest;
      fit();
    }
  });

  $effect(() => {
    const target = editor.reveal;
    if (!target) return;
    const { col, row } = parseField(target.field);
    const c = fieldCenter(col, row);
    const [px, py] = [(c.x - view.x) * view.scale, (c.y - view.y) * view.scale];
    if (px < 40 || py < 40 || px > width - 40 || py > height - 40) {
      setView(c.x - width / view.scale / 2, c.y - height / view.scale / 2, view.scale);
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
    if (event.button > 2 || drag || panFrom) return;
    // Ein offenes Namensfeld zuerst übernehmen.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    event.preventDefault();
    svg.setPointerCapture(event.pointerId);
    pointer = toMap(event);
    if (event.button === 0 && !spaceHeld) {
      drag = startDrag(editor, pointer, event.shiftKey || event.altKey);
    }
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
    const { col, row } = fieldAt(pointer);
    hoverField = terrainAt(editor.plan, col, row) ? fieldKey(col, row) : null;
    drag?.move(pointer);
  }

  function onpointerup(): void {
    panFrom = null;
    panning = false;
    drag?.end();
    drag = null;
  }

  function onpointerleave(): void {
    if (drag) return;
    pointer = null;
    hoverField = null;
  }

  let wheelMode: 'zoom' | 'pan' = 'pan';
  let wheelTime = 0;

  /**
   * Mausrad zoomt, Wischen auf dem Trackpad verschiebt, Spreizen (Strg + Rad) zoomt.
   * Ein Mausrad meldet ganze Rasten (Vielfache von 120) ohne seitlichen Anteil.
   */
  function onwheel(event: WheelEvent): void {
    event.preventDefault();
    const box = svg.getBoundingClientRect();
    const at = { x: event.clientX - box.left, y: event.clientY - box.top };
    if (event.timeStamp - wheelTime > 250) {
      const notches = (event as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0;
      const mouse =
        event.deltaMode !== 0 || (event.deltaX === 0 && notches !== 0 && notches % 120 === 0);
      wheelMode = mouse ? 'zoom' : 'pan';
    }
    wheelTime = event.timeStamp;
    if (event.ctrlKey || event.metaKey) {
      zoomBy(Math.exp(-Math.max(-60, Math.min(60, event.deltaY)) * 0.01), at);
    } else if (wheelMode === 'zoom' && !event.shiftKey) {
      zoomBy(event.deltaY < 0 ? 1.18 : 1 / 1.18, at);
    } else if (event.shiftKey && event.deltaX === 0) {
      panBy(event.deltaY, 0);
    } else {
      panBy(event.deltaX, event.deltaY);
    }
  }

  // Als nicht-passiver Listener, sonst zoomt der Browser die ganze Seite mit.
  $effect(() => {
    svg.addEventListener('wheel', onwheel, { passive: false });
    return () => svg.removeEventListener('wheel', onwheel);
  });

  const typing = () => document.activeElement?.matches('input, select, textarea, dialog *') ?? false;

  function onkeydown(event: KeyboardEvent): void {
    if (event.key === ' ' && !typing()) {
      event.preventDefault();
      spaceHeld = true;
    }
    if (event.key === 'Escape' && drag) {
      drag = null;
      editor.cancelStroke();
    }
  }
  function onkeyup(event: KeyboardEvent): void {
    if (event.key === ' ') spaceHeld = false;
  }

  const outline = (key: FieldKey): string => {
    const { col, row } = parseField(key);
    return fieldVertices(col, row)
      .map(vertexPoint)
      .map((p) => `${p.x},${p.y}`)
      .join(' ');
  };

  const highlighted = $derived.by((): FieldKey[] => {
    if (!hoverField || panning) return [];
    const { tool, plan } = editor;
    if (tool === 'brush') {
      return brushFields(plan, parseField(hoverField), editor.brushSize).map((f) =>
        fieldKey(f.col, f.row),
      );
    }
    if (tool === 'ferry') return isShore(plan, hoverField) ? [hoverField] : [];
    return tool === 'fill' || tool === 'town' || tool === 'special' ? [hoverField] : [];
  });

  const hoverEdge = $derived.by(() => {
    if (!pointer || panning || editor.tool !== 'river') return null;
    const { key, distance } = edgeAt(pointer);
    if (distance > 2.4 || !canCarryRiver(editor.plan, key)) return null;
    const [a, b] = edgeVertices(key);
    return { a: vertexPoint(a), b: vertexPoint(b) };
  });

  const center = (key: FieldKey): Point => {
    const { col, row } = parseField(key);
    return fieldCenter(col, row);
  };

  const lead = $derived(
    editor.ferryStart && pointer ? { a: center(editor.ferryStart), b: pointer } : null,
  );
  const route = $derived.by(() => {
    const ferry = editor.selectedFerry;
    return ferry && ferryPoints(editor.plan, ferry).map((p) => `${p.x},${p.y}`).join(' ');
  });

  const cursor = $derived(
    panning
      ? 'grabbing'
      : spaceHeld || editor.tool === 'hand'
        ? 'grab'
        : editor.tool === 'select'
          ? 'default'
          : 'crosshair',
  );
</script>

<svelte:window {onkeydown} {onkeyup} onblur={() => (spaceHeld = false)} />

<div class="canvas" bind:clientWidth={width} bind:clientHeight={height}>
  {#if editor.plan.geo && editor.mapOpacity > 0}
    <Basemap
      frame={{ ...editor.plan.geo, cols: editor.plan.cols, rows: editor.plan.rows }}
      {view}
      {width}
      {height}
      onproblem={(text) => editor.notify(text, 'error')}
    />
  {/if}
  <!-- Die Karte wird mit Zeiger und Tastenkürzeln bedient; alle Orte stehen zusätzlich in der Liste. -->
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
    <g class="map" opacity={editor.plan.geo ? 1 - editor.mapOpacity : 1}>{@html scene}</g>
    <g class="overlay" stroke-width={2 / view.scale}>
      {#each highlighted as field (field)}
        <polygon points={outline(field)} class="hover" />
      {/each}
      {#if hoverEdge}
        <line
          x1={hoverEdge.a.x}
          y1={hoverEdge.a.y}
          x2={hoverEdge.b.x}
          y2={hoverEdge.b.y}
          class="edge"
        />
      {/if}
      {#if editor.ferryStart}
        <polygon points={outline(editor.ferryStart)} class="selected" />
      {/if}
      {#if lead}
        <line x1={lead.a.x} y1={lead.a.y} x2={lead.b.x} y2={lead.b.y} class="lead" />
      {/if}
      {#if editor.selectedPlace}
        <polygon points={outline(editor.selectedPlace.field)} class="selected" />
      {/if}
      {#if route}<polyline points={route} class="route" />{/if}
    </g>
  </svg>
</div>

<style>
  .canvas {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: #cfcabb;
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
  .hover {
    fill: rgb(255 255 255 / 0.35);
    stroke: #23201b;
  }
  .edge {
    stroke: #14507a;
    stroke-width: 1.6;
    opacity: 0.45;
  }
  .selected {
    fill: rgb(214 116 20 / 0.12);
    stroke: #c96a0b;
    stroke-width: 0.7;
  }
  .lead {
    stroke: #1d3f66;
    stroke-dasharray: 1.5 1.5;
  }
  .route {
    stroke: #d67414;
    stroke-width: 2.6;
    opacity: 0.4;
  }
</style>
