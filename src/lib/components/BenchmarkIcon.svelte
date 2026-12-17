<script lang="ts">
	import { apiUrl, isIconUrl } from '$lib/format';
	let {
		icon,
		size = 24,
		lazy = false
	}: { icon?: string | null; size?: number; lazy?: boolean } = $props();
</script>

{#if icon}
	{#if isIconUrl(icon)}
		{#key icon}
			<img
				class="benchmark-icon"
				src={apiUrl(icon)}
				alt=""
				width={size}
				height={size}
				loading={lazy ? 'lazy' : 'eager'}
				onerror={(event) => event.currentTarget.setAttribute('hidden', '')}
			/>
		{/key}
	{:else}
		<span aria-hidden="true">{icon}</span>
	{/if}
{/if}

<style>
	.benchmark-icon {
		object-fit: contain;
		flex-shrink: 0;
	}
</style>
