// Prerendered benchmark-version index (every member → its family, newest
// first); read by the benchmark page's version switcher via `loadVersionIndex`.
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { buildVersionIndex } from '$lib/data/service';

export const prerender = !process.env.BUILD_NO_PRERENDER;

export const GET: RequestHandler = async () => json(await buildVersionIndex());
