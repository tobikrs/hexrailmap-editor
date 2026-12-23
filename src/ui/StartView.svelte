<script lang="ts">
  import { addFerry, addPlace, setRivers } from '../core/commands.ts';
  import {
    boardSize,
    DEFAULT_COLS,
    DEFAULT_ROWS,
    edgeBetween,
    edgeNet,
    fieldVertices,
    netPath,
    type VertexKey,
  } from '../core/hex.ts';
  import { createPlan, isWater, terrainAt, type Plan, type Terrain } from '../core/plan.ts';
  import { buildScene } from '../render/scene.ts';
  import { shapesToSvg } from '../render/svg.ts';

  interface Props {
    onblank: () => void;
    ongenerate: () => void;
    onexample: () => void;
    onopen: () => void;
  }
  let { onblank, ongenerate, onexample, onopen }: Props = $props();

  const COLS = 7;
  const ROWS = 5;
  const SIGNS: Record<string, Terrain> = { '.': 'land', '^': 'hill', '~': 'sea', o: 'lake' };

  /** Kleiner Plan aus einer Textskizze, gezeichnet wie die echten. */
  const sketch = (rows: string): Plan => ({
    ...createPlan(COLS, ROWS),
    terrain: [...rows.replaceAll(/\s/g, '')].map((sign) => SIGNS[sign] ?? 'land'),
  });

  /** Fluss entlang der Kanten von der Quelle bis zur Mündung. */
  function withRiver(plan: Plan, from: VertexKey, to: VertexKey): Plan {
    const net = edgeNet(COLS, ROWS, (a, b) =>
      [a, b].every((f) => !isWater(terrainAt(plan, f.col, f.row))),
    );
    const path = netPath(net, from, to) ?? [];
    return setRivers(path.slice(1).map((v, i) => edgeBetween(path[i]!, v)), true).apply(plan);
  }

  const landscape = withRiver(
    sketch('~~~.... ~~..... ~...^.. ...^^^. ..^^^^^'),
    fieldVertices(5, 3)[0]!,
    fieldVertices(1, 1)[2]!,
  );

  const example = [
    addPlace('1,1', 'town', 'Emden'),
    addPlace('4,3', 'town', 'Celle'),
    addPlace('5,1', 'special', 'Kiel'),
    addFerry('1,1', '5,1'),
  ].reduce((plan, command) => command.apply(plan), sketch('.~~~~.. ..~~~.. ...~... .^..... ^^^....'));

  const choices = $derived([
    {
      title: 'Leerer Plan',
      text: `${DEFAULT_COLS} × ${DEFAULT_ROWS} Felder, füllt ein A3-Blatt.`,
      plan: sketch(''.padEnd(COLS * ROWS, '.')),
      run: onblank,
    },
    {
      title: 'Aus echter Landschaft',
      text: 'Ort suchen, Ausschnitt wählen, fertig ist der Plan.',
      plan: landscape,
      run: ongenerate,
    },
    {
      title: 'Beispiel öffnen',
      text: 'Deutschland, Nordseeküste oder Schweiz.',
      plan: example,
      run: onexample,
    },
  ]);
  const size = boardSize(COLS, ROWS);
</script>

<section aria-labelledby="start">
  <h2 id="start">Womit möchtest du beginnen?</h2>
  <div class="choices">
    {#each choices as { title, text, plan, run } (title)}
      <button type="button" class="quiet" onclick={run}>
        <svg viewBox="-1 -1 {size.width + 2} {size.height + 2}" aria-hidden="true">
          {@html shapesToSvg(buildScene(plan))}
        </svg>
        <b>{title}</b>
        <span class="note">{text}</span>
      </button>
    {/each}
  </div>
  <p class="note">
    Oder eine gespeicherte Plandatei hierher ziehen.
    <button type="button" onclick={onopen}>Datei öffnen</button>
  </p>
</section>

<style>
  section {
    position: absolute;
    inset: 0;
    display: grid;
    align-content: safe center;
    justify-items: center;
    padding: var(--s4);
    overflow-y: auto;
    background: var(--desk);
  }
  h2,
  .choices,
  p {
    width: min(60rem, 100%);
  }
  h2 {
    margin-bottom: var(--s4);
    font-size: var(--text-l);
  }
  .choices {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
    /* Der Abstand lässt die Linienfarbe durch und trennt so in jeder Anordnung. */
    gap: 1px;
    border: 1px solid var(--line);
    background: var(--line);
  }
  .choices button {
    flex-direction: column;
    align-items: flex-start;
    justify-content: flex-start;
    gap: 0;
    text-align: left;
    padding: var(--s5);
    border: 0;
    border-radius: 0;
    background: var(--paper);
    white-space: normal;
  }
  .choices button:focus-visible {
    outline-offset: -4px;
  }
  svg {
    width: 100%;
    margin-bottom: var(--s3);
    font-family: 'Fira Sans', sans-serif;
    font-kerning: none;
    font-variant-ligatures: none;
  }
  p {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s3);
    margin-top: var(--s4);
  }
</style>
