<script lang="ts">
  import FileMenu from '../FileMenu.svelte';
  import Inspector from '../Inspector.svelte';
  import Act from '../parts/Act.svelte';
  import Blend from '../parts/Blend.svelte';
  import Notice from '../parts/Notice.svelte';
  import Saved from '../parts/Saved.svelte';
  import Switcher from '../parts/Switcher.svelte';
  import TitleField from '../parts/TitleField.svelte';
  import Zoom from '../parts/Zoom.svelte';
  import type { LayoutProps } from '../shell.ts';
  import StartView from '../StartView.svelte';
  import Toolbar from '../Toolbar.svelte';

  let { shell, map }: LayoutProps = $props();
  const { editor } = $derived(shell);

  let windowWidth = $state(0);
  /** Eigenschaftenbereich samt Abstand; auf schmalen Fenstern darf er den Plan verdecken. */
  const inset = $derived({ right: windowWidth >= 1100 ? 272 : 0 });
</script>

<svelte:window bind:innerWidth={windowWidth} />

<div class="app">
  <header>
    <h1>Dampfross Map-Editor</h1>
    <FileMenu entries={shell.fileEntries} />
    <TitleField {shell} />
    <div class="group">
      <Act action={shell.actions.undo} class="quiet icon" />
      <Act action={shell.actions.redo} class="quiet icon" />
    </div>
    <span class="space"></span>
    <div class="group">
      <Act action={shell.actions.places} class="quiet" />
      <Act action={shell.actions.check} class="quiet {shell.actions.check.icon}" />
    </div>
    <div class="group">
      <Act action={shell.actions.save} />
      <Act action={shell.actions.generate} />
      <Act action={shell.actions.print} class="primary" />
      <Act action={shell.actions.help} class="quiet icon" />
      <Switcher {shell} />
    </div>
  </header>

  <div class="left"><Toolbar {editor} disabled={shell.starting} /></div>
  <main>
    {@render map({ inset })}
    <Inspector {editor} findings={shell.findings} />
    {#if shell.starting}<StartView {shell} />{/if}
    <Notice {shell} />
  </main>

  <footer>
    <span class="hint" data-testid="schritt">{shell.hint}</span>
    {#if !shell.starting}
      <span class="tabular" data-testid="feld">{shell.hoverText}</span>
      <Saved {shell} />
      <Blend {shell} />
      <Zoom {shell} />
    {/if}
  </footer>
</div>

<style>
  .app {
    display: grid;
    grid-template: auto minmax(0, 1fr) auto / var(--tools-width) minmax(0, 1fr);
    height: 100vh;
  }
  header,
  footer {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    background: var(--bar);
  }
  header {
    gap: var(--s1) var(--s3);
    min-height: var(--bar-height);
    padding: var(--s1) var(--s3) var(--s1) var(--s4);
    border-bottom: 1px solid var(--line);
  }
  h1 {
    font-size: var(--text-m);
    font-weight: 700;
    white-space: nowrap;
  }
  header :global(.title) {
    flex: 100 1 8rem;
    max-width: 17rem;
  }
  .group {
    display: flex;
    gap: var(--s1);
  }
  .space {
    flex: 1;
  }
  .group :global([aria-pressed='true']),
  .group :global([aria-pressed='true']:hover:not(:disabled)) {
    border-color: var(--line);
    background: var(--pressed);
  }
  .group :global(.error:not(:disabled) svg) {
    color: var(--error);
  }
  .group :global(.warning:not(:disabled) svg) {
    color: var(--warning);
  }
  .left {
    display: grid;
    min-height: 0;
    border-right: 1px solid var(--line);
    background: var(--bar);
  }
  main {
    position: relative;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }
  footer {
    gap: 0 var(--s5);
    min-height: 2.25rem;
    padding: 0 var(--s2) 0 var(--s4);
    border-top: 1px solid var(--line);
    font-size: var(--text-s);
    color: var(--muted);
  }
  footer > * {
    white-space: nowrap;
  }
  .hint {
    flex: 1 1 24rem;
    min-width: 0;
    overflow: hidden;
    font-size: var(--text-m);
    text-overflow: ellipsis;
    color: var(--ink);
  }
  @media (max-width: 1180px) {
    h1 {
      position: absolute;
      width: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
  }
</style>
