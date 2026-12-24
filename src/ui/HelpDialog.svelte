<script lang="ts">
  import { APP_NAME, APP_SUBTITLE } from '../core/app-name.ts';
  import { TERRAIN_NAMES } from '../core/plan.ts';
  import Dialog from './Dialog.svelte';
  import ReportButton from './ReportButton.svelte';
  import VersionLine from './VersionLine.svelte';
  import { TERRAIN_KEYS, TOOLS } from './tools.ts';

  let { onclose, onabout }: { onclose: () => void; onabout: () => void } = $props();

  const groups: { title: string; rows: [string, string][] }[] = [
    { title: 'Werkzeuge', rows: TOOLS.map((t) => [t.key, t.title]) },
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
        ['Umschalt + ziehen', 'Fluss löschen'],
        ['Escape', 'Abbrechen, schließen'],
        ['K', 'Echte Landschaft, Ausschnitt ändern'],
        ['Strg + S', 'Als Datei speichern'],
        ['Strg + O', 'Datei öffnen'],
        ['Strg + P', 'Drucken'],
        ['/ oder Strg + K', 'Suchen und Befehle'],
        ['?', 'Diese Übersicht'],
      ],
    },
    {
      title: 'Kartenmodus',
      rows: [
        ['Ziehen', 'Karte verschieben'],
        ['Mausrad', 'Zoomen'],
        ['Pfeiltasten', 'Um ein Feld verschieben, mit Umschalt um acht'],
        ['+ / −', 'Näher / weiter weg'],
        ['0', 'Zurück zum ersten Ausschnitt'],
        ['/ oder Strg + K', 'Ort suchen'],
        ['Eingabetaste', 'Ausschnitt übernehmen'],
        ['Escape', 'Abbrechen'],
        ['M', 'Messwerte'],
      ],
    },
  ];
</script>

{#snippet footer()}
  <div class="about">
    <div>
      <p><b>{APP_NAME}</b> <span class="note">{APP_SUBTITLE}</span></p>
      <p class="note"><VersionLine /></p>
    </div>
    <div class="ways">
      <ReportButton />
      <button type="button" onclick={onabout}>Über, Quellen, Datenschutz</button>
    </div>
  </div>
{/snippet}

<Dialog title="Tastenkürzel" width="46rem" {onclose} {footer}>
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
    grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
    gap: var(--s5);
  }
  .about {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2) var(--s4);
  }
  .ways {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  h3 {
    margin-bottom: var(--s2);
  }
  dl {
    display: grid;
    grid-template-columns: 8.5rem 1fr;
    gap: var(--s1) var(--s3);
  }
  kbd {
    display: inline-block;
    min-width: 1.5rem;
    padding: 0 var(--s1);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--paper);
    font: inherit;
    font-size: var(--text-s);
    line-height: 1.6;
    text-align: center;
  }
</style>
