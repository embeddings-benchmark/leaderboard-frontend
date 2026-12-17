<script lang="ts" generics="T extends string">
	// Labelled `<select>` for a chart axis (the Perf × Size / Perf × Time
	// toolbar). Options are `{ value, label }` pairs; `onChange` gets the value.
	interface Props {
		label: string;
		value: T;
		options: readonly { value: T; label: string }[];
		onChange: (value: T) => void;
	}
	let { label, value, options, onChange }: Props = $props();
	const id = $props.id();
</script>

<span class="axis-select">
	<label for={id}>{label}</label>
	<select class="score-picker" {id} {value} onchange={(e) => onChange(e.currentTarget.value as T)}>
		{#each options as o (o.value)}
			<option value={o.value}>{o.label}</option>
		{/each}
	</select>
</span>

<style>
	.axis-select {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}
	label {
		font-size: 13px;
		font-weight: 600;
		color: var(--text-muted);
	}
</style>
