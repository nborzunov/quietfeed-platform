<script lang="ts">
    import { enhance } from "$app/forms";
	import { invalidate } from "$app/navigation";
    import type { PageProps } from "./$types";

    let { data, }: PageProps = $props();
    let rssLink = $state("");
    $effect(() => console.log(data))
</script>

<p><a href="/sign-in">Sign in</a></p>

<button onclick={() => invalidate(() => true)}>reload</button>

<form method="POST" use:enhance>
    <input name="rssLink" placeholder="Paste your RSS link" bind:value={rssLink} />
    <button>Send</button>
</form>

{#if data.api.feeds}
   {#if data.api.feeds.length === 0}
   empty feeds
   {:else}
   {#each data.api.feeds as feed}
   {feed.lastFetchAt}
   {feed.feedTitle}
   {/each}
   {/if}
{/if}

