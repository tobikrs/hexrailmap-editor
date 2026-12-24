<!--
  Shows everything that goes to GitHub before anything goes there. The link below is the only way out; until it
  is followed, the app asks GitHub for nothing.
-->
<script lang="ts">
  import { planSecrets } from '../core/redact.ts';
  import type { Plan } from '../core/plan.ts';
  import Dialog from './Dialog.svelte';
  import { reportFields, reportLink, type ReportData, type ReportKind } from './report.ts';
  import { reporting, type ReportRequest } from './reporting.svelte.ts';
  import { VERSION } from './version.ts';

  interface Props {
    request: ReportRequest;
    /** The open plan, `null` on the start view. */
    plan: Plan | null;
    onclose: () => void;
  }
  let { request, plan, onclose }: Props = $props();

  let kind = $state<ReportKind>('bug');
  let withExcerpt = $state(false);
  const excerpt = $derived(
    request.excerpt ?? (plan?.geo ? { ...plan.geo, cols: plan.cols, rows: plan.rows } : undefined),
  );
  const data = $derived<ReportData>({
    kind,
    version: VERSION.id,
    browser: navigator.userAgent,
    ...(request.error ? { error: request.error } : {}),
    ...(plan ? { plan: { cols: plan.cols, rows: plan.rows, places: plan.places.length } } : {}),
    ...(withExcerpt && excerpt ? { excerpt } : {}),
  });
  const secrets = $derived([...reporting.secrets, ...(plan ? planSecrets(plan) : [])]);
  const fields = $derived(reportFields(data, secrets));
</script>

<Dialog title="Fehler oder Wunsch melden" width="34rem" {onclose}>
  <div class="report" data-testid="melden">
    <p>
      Meldungen gehen an GitHub. Dort sind sie <b>öffentlich</b> und tragen deinen GitHub-Namen, und du brauchst ein
      kostenloses GitHub-Konto. Abgeschickt wird erst dort, von dir.
    </p>
    {#if !request.error}
      <fieldset>
        <legend>Was möchtest du melden?</legend>
        <label><input type="radio" name="meldung" value="bug" bind:group={kind} /> Einen Fehler</label>
        <label><input type="radio" name="meldung" value="wish" bind:group={kind} /> Einen Wunsch</label>
      </fieldset>
    {/if}
    {#if kind === 'bug' && excerpt}
      <div class="excerpt">
        {#if request.generator}
          <p>
            Für einen Fehler im Generator hilft der Kartenausschnitt sehr. Bitte schick ihn mit, wenn er nicht verrät,
            was du für dich behalten willst.
          </p>
        {/if}
        <label><input type="checkbox" bind:checked={withExcerpt} /> Kartenausschnitt mitschicken</label>
        <p class="note">Er kann verraten, wo du wohnst.</p>
      </div>
    {/if}
    <section aria-labelledby="meldung-angaben">
      <h3 id="meldung-angaben">Das geht mit</h3>
      <dl data-testid="angaben">
        {#each fields as field (field.name)}
          <dt>{field.label}</dt>
          <dd class={{ error: field.name === 'error' }}>{field.value}</dd>
        {/each}
      </dl>
      {#if kind === 'bug'}
        <p class="note">Titel des Plans, Ortsnamen, Dateiname und Suchwort gehen nie mit. Entferntes steht als […] da.</p>
      {/if}
    </section>
    <p><a class="go" href={reportLink(data, secrets)} target="_blank" rel="noopener noreferrer">Weiter zu GitHub</a></p>
  </div>
</Dialog>

<style>
  .report {
    display: grid;
    gap: var(--s4);
  }
  fieldset,
  section,
  .excerpt {
    display: grid;
    gap: var(--s2);
  }
  legend {
    margin-bottom: var(--s2);
  }
  label {
    display: flex;
    gap: var(--s2);
    cursor: pointer;
  }
  dl {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: var(--s1) var(--s3);
    overflow-wrap: anywhere;
  }
  dt {
    color: var(--muted);
  }
  .error {
    max-height: 9rem;
    overflow-y: auto;
    white-space: pre-wrap;
  }
  .go {
    display: inline-flex;
    align-items: center;
    min-height: var(--control);
    padding: 0 var(--s4);
    border-radius: 99px;
    background: var(--accent);
    color: var(--paper);
    text-decoration: none;
  }
  .go:hover {
    background: var(--accent-dark);
  }
</style>
