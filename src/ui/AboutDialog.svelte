<!-- “Über, Quellen, Datenschutz” (about, sources, privacy). Reachable from help, start view, map mode and `?seite=ueber`. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import type { PackageLicense } from '../../scripts/licenses.ts';
  import { APP_NAME, APP_SUBTITLE } from '../core/app-name.ts';
  import { LINKS } from '../geo/services.ts';
  import { ELEVATION_CREDITS } from '../geo/sources.ts';
  import Dialog from './Dialog.svelte';
  import { operatorFrom } from './operator.ts';
  import ReportButton from './ReportButton.svelte';
  import { VERSION } from './version.ts';
  import VersionLine from './VersionLine.svelte';

  let { onclose }: { onclose: () => void } = $props();

  const { contact, imprint } = operatorFrom(import.meta.env);

  /** Who receives what; only what the providers or the app's own behaviour bear out. */
  const recipients: { who: string; when: string; what: string; link?: [string, string] }[] = [
    {
      who: 'GitHub Pages (Anbieter dieser Seite)',
      when: 'Bei jedem Besuch.',
      what: 'Deine IP-Adresse. GitHub speichert sie laut eigenen Angaben.',
      link: [LINKS.githubPages, 'Angaben von GitHub'],
    },
    {
      who: 'OpenFreeMap (Ungarn, ausgeliefert über Cloudflare)',
      when: 'Erst wenn du die echte Karte öffnest.',
      what: 'Deine IP-Adresse und der Kartenausschnitt. Laut Anbieter stehen in den Protokollen keine IP-Adressen, und sie werden meist nach 7 Tagen gelöscht. Er sieht sich selbst als Verantwortlichen.',
      link: [LINKS.openFreeMapPrivacy, 'Datenschutz bei OpenFreeMap'],
    },
    {
      who: 'Amazon S3 (Höhendaten)',
      when: 'Erst wenn du die echte Karte öffnest.',
      what: 'Deine IP-Adresse und der Kartenausschnitt. Die Daten werden in die USA übermittelt.',
    },
    {
      who: 'Photon (komoot)',
      when: 'Nur wenn du nach einem Ort suchst.',
      what: 'Deine IP-Adresse und dein Suchwort. Der Anbieter nennt keine Speicherdauer.',
      link: [LINKS.photon, 'Photon'],
    },
    {
      who: 'Wikimedia (Wikipedia, Wikidata und Commons, USA)',
      when: 'Erst wenn du mit der Maus auf einem Ort eines Plans aus echter Landschaft stehen bleibst oder ihn auswählst. Unter „Datei“ kannst du die Ortsinfo ausschalten.',
      what: 'Deine IP-Adresse und der Name des Ortes, wenn die Suche im Umkreis nötig ist auch seine ungefähre Lage. Die Daten werden in die USA übermittelt.',
      link: [LINKS.wikimediaPrivacy, 'Datenschutz bei Wikimedia'],
    },
    {
      who: 'GitHub (Meldungen)',
      when: 'Erst wenn du eine Meldung öffnest.',
      what: 'Deine IP-Adresse und die Angaben, die das Fenster vorher zeigt. Abgeschickte Meldungen sind öffentlich und tragen deinen GitHub-Namen.',
    },
    {
      who: 'Dein Browser',
      when: 'Beim Bearbeiten.',
      what: 'Deine Pläne liegen nur auf deinem Gerät.',
    },
  ];

  let licenses = $state.raw<PackageLicense[] | null>(null);
  let failed = $state(false);
  onMount(async () => {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}licenses.json`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      licenses = (await response.json()) as PackageLicense[];
    } catch (error) {
      console.warn('Lizenztexte nicht geladen', error);
      failed = true;
    }
  });
</script>

{#snippet link(url: string, text: string)}
  <a href={url} target="_blank" rel="noopener noreferrer">{text}</a>
{/snippet}

<Dialog title="Über, Quellen, Datenschutz" width="46rem" {onclose}>
  <!-- Takes the focus, so that the arrow keys scroll. -->
  <div class="about" data-focus tabindex="-1" data-testid="ueber">
    <section>
      <p><b>{APP_NAME}</b> {APP_SUBTITLE}.</p>
      <p>Spielpläne von Hand zeichnen oder aus echter Landschaft erzeugen und drucken. Der Code ist mit KI-Unterstützung entstanden.</p>
      <p>Lizenz des Codes: GNU Affero General Public License, Version 3 (AGPL-3.0). Der Text steht unten bei den Lizenztexten.</p>
      <p>
        <VersionLine /> ·
        {@render link(VERSION.source, 'Quelltext auf GitHub')}
      </p>
      <p><ReportButton /></p>
    </section>

    <section aria-labelledby="ueber-kontakt">
      <h3 id="ueber-kontakt">Kontakt</h3>
      {#if contact}
        <p>{contact.name}, <a href="mailto:{contact.email}">{contact.email}</a></p>
      {:else}
        <p>Folgt in Kürze.</p>
      {/if}
    </section>

    {#if imprint}
      <section aria-labelledby="ueber-impressum">
        <h3 id="ueber-impressum">Impressum</h3>
        <address>
          {imprint.name}<br />
          {#each imprint.address as line, i (i)}{line}<br />{/each}
          {#if contact}<a href="mailto:{contact.email}">{contact.email}</a>{/if}
        </address>
      </section>
    {/if}

    <section aria-labelledby="ueber-datenschutz">
      <h3 id="ueber-datenschutz">Datenschutz</h3>
      <p>Die App nutzt keine Cookies und keine Statistik, ihre Schriften lädt sie vom eigenen Server. Beim Start fragt sie keinen fremden Dienst an.</p>
      <ul class="recipients">
        {#each recipients as entry (entry.who)}
          <li>
            <b>{entry.who}</b>
            <p>{entry.when} {entry.what}</p>
            {#if entry.link}<p>{@render link(entry.link[0], entry.link[1])}</p>{/if}
          </li>
        {/each}
      </ul>
    </section>

    <section aria-labelledby="ueber-quellen">
      <h3 id="ueber-quellen">Quellen</h3>
      <ul class="sources">
        <li>
          Kartendaten, auch in den Beispielen: © {@render link(LINKS.osmCopyright, 'OpenStreetMap-Mitwirkende')}, Lizenz
          ODbL
        </li>
        <li>
          Kartendienst: {@render link(LINKS.openFreeMap, 'OpenFreeMap')} © {@render link(LINKS.openMapTiles, 'OpenMapTiles')}
          Data from OpenStreetMap
        </li>
        <li>Ortssuche: {@render link(LINKS.photon, 'Photon')}, Daten © OpenStreetMap-Mitwirkende</li>
        <li>Küsten, große Flüsse und Ländergrenzen: {@render link(LINKS.naturalEarth, 'Natural Earth')}, gemeinfrei</li>
        <li>Ortsinfo: Texte aus der Wikipedia (CC BY-SA), Fotos von Wikimedia Commons mit Fotograf und Lizenz am Bild</li>
        <li>Schriften: Fira Sans, Fraunces und Geist, SIL Open Font License 1.1</li>
        <li>
          Höhen: {@render link(LINKS.terrainTiles, 'Mapzen/Tilezen Terrain Tiles')}
          <ul>
            {#each ELEVATION_CREDITS as credit (credit)}<li>{credit}</li>{/each}
          </ul>
        </li>
      </ul>
    </section>

    <section aria-labelledby="ueber-lizenzen">
      <h3 id="ueber-lizenzen">Lizenztexte</h3>
      {#if licenses}
        <div data-testid="lizenzen">
          {#each licenses as entry (`${entry.name} ${entry.version}`)}
            <details>
              <summary>{entry.name} {entry.version} <span class="note">{entry.license}</span></summary>
              <pre>{entry.text}</pre>
            </details>
          {/each}
        </div>
      {:else if failed}
        <p>Die Lizenztexte ließen sich nicht laden.</p>
      {:else}
        <p class="note">Wird geladen …</p>
      {/if}
    </section>
  </div>
</Dialog>

<style>
  .about {
    display: grid;
    gap: var(--s5);
    outline: none;
    overflow-wrap: anywhere;
  }
  section,
  .recipients {
    display: grid;
    gap: var(--s2);
  }
  .recipients li {
    padding-top: var(--s2);
    border-top: 1px solid var(--line);
  }
  .sources {
    display: grid;
    gap: var(--s1);
  }
  .sources ul {
    padding-left: var(--s4);
    color: var(--muted);
  }
  address {
    font-style: normal;
  }
  a {
    color: inherit;
  }
  summary {
    padding: var(--s1) 0;
    cursor: pointer;
  }
  pre {
    margin: 0 0 var(--s3);
    padding: var(--s3);
    border-radius: var(--radius);
    background: var(--hover);
    font-size: var(--text-s);
    white-space: pre-wrap;
  }
</style>
