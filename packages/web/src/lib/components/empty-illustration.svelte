<script lang="ts">
	import {
		BellIcon,
		HeartIcon,
		ClockIcon,
		MagnifyingGlassIcon,
	} from 'phosphor-svelte'
	let {
		variant = 'posts',
	}: {
		variant?:
			| 'subscriptions'
			| 'posts'
			| 'favorites'
			| 'later'
			| 'search'
			| 'notifications'
	} = $props()
</script>

<svg
	class="mx-auto h-auto w-44 max-w-full"
	viewBox="0 0 320 210"
	fill="none"
	aria-hidden="true"
>
	{#if variant === 'subscriptions'}
		<ellipse cx="160" cy="181" rx="112" ry="13" fill="var(--color-sunken)" />
		<circle
			cx="158"
			cy="104"
			r="84"
			fill="var(--color-accent-soft)"
			opacity=".45"
		/>
		<rect
			x="74"
			y="34"
			width="172"
			height="136"
			rx="19"
			fill="var(--color-reader)"
			stroke="var(--color-line)"
			stroke-width="1.5"
		/>
		<rect
			x="89"
			y="49"
			width="142"
			height="61"
			rx="12"
			fill="var(--color-sunken)"
		/>
		<circle cx="205" cy="67" r="8" fill="var(--color-accent)" opacity=".78" />
		<path
			d="m89 101 35-34 27 25 20-18 30 36H89Z"
			fill="var(--color-accent)"
			opacity=".44"
		/>
		<rect
			x="90"
			y="123"
			width="91"
			height="7"
			rx="3.5"
			fill="var(--color-ink)"
			opacity=".76"
		/>
		<rect
			x="90"
			y="139"
			width="119"
			height="5"
			rx="2.5"
			fill="var(--color-muted)"
			opacity=".4"
		/>
		<rect
			x="90"
			y="151"
			width="78"
			height="5"
			rx="2.5"
			fill="var(--color-muted)"
			opacity=".28"
		/>
		<g transform="rotate(-7 57 98)">
			<rect
				x="20"
				y="69"
				width="72"
				height="59"
				rx="14"
				fill="var(--color-reader)"
				stroke="var(--color-line)"
				stroke-width="1.5"
			/>
			<rect
				x="28"
				y="77"
				width="56"
				height="42"
				rx="9"
				fill="var(--color-accent)"
				opacity=".18"
			/>
			<path d="m49 88 16 10-16 10V88Z" fill="var(--color-accent)" />
		</g>
		<g transform="rotate(6 267 76)">
			<rect
				x="229"
				y="49"
				width="72"
				height="55"
				rx="14"
				fill="var(--color-reader)"
				stroke="var(--color-line)"
				stroke-width="1.5"
			/>
			<path
				d="M241 77h3m5-8v16m6-12v8m6-14v20m6-13v6m6-10v14m6-7v2m6-12v10"
				stroke="var(--color-accent)"
				stroke-width="3"
				stroke-linecap="round"
			/>
		</g>
		<circle cx="251" cy="148" r="19" fill="var(--color-ink)" />
		<path d="m248 140 11 8-11 8v-16Z" fill="var(--color-canvas)" />
	{:else}
		<ellipse cx="160" cy="183" rx="105" ry="12" fill="var(--color-sunken)" />
		<circle
			cx="160"
			cy="101"
			r="80"
			fill="var(--color-accent-soft)"
			opacity=".45"
		/>
		{#if variant === 'posts'}
			<path
				d="M160 58C133 39 97 38 65 46v116c33-8 65-5 95 12 30-17 62-20 95-12V46c-32-8-68-7-95 12Z"
				fill="var(--color-reader)"
				stroke="var(--color-line)"
				stroke-width="2"
				stroke-linejoin="round"
			/>
			<path d="M160 58v116" stroke="var(--color-line)" stroke-width="2" />
			<path
				d="M84 69c20-3 37 0 56 8m-56 13c20-3 37 0 56 8m-56 13c20-3 37 0 56 8m40-42c19-8 36-11 56-8m-56 29c19-8 36-11 56-8m-56 29c19-8 36-11 56-8"
				stroke="var(--color-muted)"
				stroke-width="5"
				stroke-linecap="round"
				opacity=".45"
			/>
			<path
				d="M194 42v57l15-11 15 11V40"
				fill="var(--color-accent)"
				opacity=".85"
			/>
		{:else if variant === 'favorites'}
			<rect
				x="83"
				y="48"
				width="142"
				height="124"
				rx="14"
				fill="var(--color-sunken)"
				stroke="var(--color-line)"
				stroke-width="2"
				transform="rotate(-9 154 110)"
			/>
			<rect
				x="94"
				y="34"
				width="142"
				height="132"
				rx="14"
				fill="var(--color-reader)"
				stroke="var(--color-line)"
				stroke-width="2"
			/>
			<g transform="translate(129 56)" class="text-accent">
				<HeartIcon size={72} weight="fill" />
			</g>
			<path
				d="M119 142h91"
				stroke="var(--color-muted)"
				stroke-width="5"
				stroke-linecap="round"
				opacity=".4"
			/>
		{:else if variant === 'notifications'}
			<rect
				x="72"
				y="49"
				width="138"
				height="120"
				rx="14"
				fill="var(--color-reader)"
				stroke="var(--color-line)"
				stroke-width="2"
			/>
			<path
				d="M94 77h67m-67 21h91m-91 21h43"
				stroke="var(--color-muted)"
				stroke-width="5"
				stroke-linecap="round"
				opacity=".4"
			/>
			<circle cx="217" cy="137" r="44" fill="var(--color-accent-soft)" />
			<g transform="translate(177 97)" class="text-accent">
				<BellIcon size={80} weight="regular" />
			</g>
		{:else if variant === 'later'}
			<rect
				x="72"
				y="49"
				width="138"
				height="120"
				rx="14"
				fill="var(--color-reader)"
				stroke="var(--color-line)"
				stroke-width="2"
			/>
			<path
				d="M94 77h67m-67 21h91m-91 21h43"
				stroke="var(--color-muted)"
				stroke-width="5"
				stroke-linecap="round"
				opacity=".4"
			/>
			<circle cx="217" cy="137" r="44" fill="var(--color-accent-soft)" />
			<g transform="translate(177 97)" class="text-accent">
				<ClockIcon size={80} weight="regular" />
			</g>
		{:else}
			<rect
				x="73"
				y="41"
				width="146"
				height="130"
				rx="14"
				fill="var(--color-reader)"
				stroke="var(--color-line)"
				stroke-width="2"
			/>
			<path
				d="M95 70h94m-94 22h68m-68 22h45"
				stroke="var(--color-muted)"
				stroke-width="5"
				stroke-linecap="round"
				opacity=".4"
			/>
			<g transform="translate(162 100)" class="text-accent">
				<MagnifyingGlassIcon size={86} weight="regular" />
			</g>
		{/if}
	{/if}
</svg>
