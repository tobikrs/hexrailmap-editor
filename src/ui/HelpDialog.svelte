<script lang="ts">
  import { TERRAIN_NAMES } from '../core/plan.ts';
  import Dialog from './Dialog.svelte';
  import { TERRAIN_KEYS, TOOLS } from './tools.ts';

  let { onclose }: { onclose: () => void } = $props();

  const groups: { title: string; rows: [string, string][] }[] = [
    { title: 'Werkzeuge', rows: TOOLS.map((t) => [t.key, t.name]) },
    {
      title: 'Gelände',
      rows: [
        ...TERRAIN_KEYS.map((t): [string, string] => [t.key, TERRAIN_NAMES[t.terrain]]),
        ['#', 'Pinselbreite wechseln'],
      ],
    },
    {
      title: 'Karte',
      rows: [
        ['Mausrad', 'Zoomen'],
        ['Trackpad wischen', 'Verschieben'],
        ['Trackpad spreizen', 'Zoomen'],
        ['Leertaste + ziehen', 'Verschieben'],
        ['Pfeiltasten', 'Verschieben'],
        ['+ / −', 'Größer / kleiner'],
        ['0', 'Ganzen Plan zeigen'],
      ],
    },
    {
      title: 'Bearbeiten',
      rows: [
        ['Strg + Z', 'Rückgängig'],
        ['Strg + Y', 'Wiederholen'],
        ['Entf', 'Auswahl löschen'],
        ['Escape', 'Abbrechen'],
        ['G', 'Plan aus echter Karte erzeugen'],
        ['Strg + S', 'Als Datei speichern'],
        ['Strg + O', 'Datei öffnen'],
        ['Strg + P', 'Drucken'],
        ['?', 'Diese Übersicht'],
      ],
    },
  ];
</script>

<Dialog title="Tastenkürzel" width="46rem" {onclose}>
  <div class="groups">
    {#each groups as group (group.title)}
      <section>
        <h3>{group.title}</h3>
        <dl>
          {#each group.rows as [key, text] (key)}
            <dt><kbd>{key}</kbd></dt>
            <dd>{text}</dd>
          {/each}
        </dl>
      </section>
    {/each}
  </div>
</Dialog>

<style>
  .groups {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(19rem, 1fr));
    gap: 0.6rem 2rem;
    padding: 0.6rem 1.2rem 1.4rem;
  }
  h3 {
    margin: 0.4rem 0;
    font-size: 0.95rem;
  }
  dl {
    display: grid;
    grid-template-columns: 9.5rem 1fr;
    gap: 0.35rem 0.6rem;
    margin: 0;
  }
  dd {
    margin: 0;
  }
  kbd {
    padding: 0.05rem 0.4rem;
    border: 1px solid var(--line);
    border-radius: 4px;
    background: #fff;
    font: inherit;
    font-size: 0.85rem;
  }
</style>
