<script lang="ts">
  import type { Shell } from './shell.ts';
  import { SKETCH, startChoices } from './start-choices.ts';

  let { shell }: { shell: Shell } = $props();

  const run = {
    blank: () => shell.startBlank(),
    generate: () => shell.generate(),
    example: () => shell.showExamples(),
  };
</script>

<section aria-labelledby="start">
  <h2 id="start">Womit möchtest du beginnen?</h2>
  <div class="choices">
    {#each startChoices() as { id, title, text, drawing } (id)}
      <button type="button" class="quiet" onclick={run[id]}>
        <svg viewBox="-1 -1 {SKETCH.width + 2} {SKETCH.height + 2}" aria-hidden="true">
          {@html drawing}
        </svg>
        <b>{title}</b>
        <span class="note">{text}</span>
      </button>
    {/each}
  </div>
  <p class="note">
    Oder eine gespeicherte Plandatei hierher ziehen.
    <button type="button" onclick={() => shell.openFile()}>Datei öffnen</button>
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
