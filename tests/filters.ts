import type { Page } from '@playwright/test';

/**
 * Start every page of the test with the filter sidebar unfolded (it's folded
 * by default; opening it sticks for the session via `filters-open`).
 */
export async function startWithFiltersOpen(page: Page): Promise<void> {
	await page.addInitScript(() => sessionStorage.setItem('filters-open', '1'));
}
