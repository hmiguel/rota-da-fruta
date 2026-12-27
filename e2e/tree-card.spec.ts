import type { Page } from '@playwright/test';
import { expect, fakeApi, test } from './fixtures.ts';

type Packed = { species: string[]; trees: [string, number, number, string | null, number, number][] };
async function open(page: Page, path = '/', species = 'olive') {
	const data = (await (await page.request.get('/trees.json')).json()) as Packed;
	const tree = data.trees.find((t) => t[1] === data.species.indexOf(species) && t[3])!;
	await page.goto(`${path}?e2e=1&arvore=${tree[0]}`);
	await expect(page.getByTestId('tree-sheet')).toBeVisible();
	return tree;
}
const height = async (page: Page) => (await page.getByTestId('tree-sheet').boundingBox())!.height;

for (const [w, h] of [
	[360, 640],
	[390, 844]
])
	test(`${w}x${h}: opens at half height, with directions in reach and the tree in sight`, async ({ page }) => {
		await fakeApi(page);
		await page.setViewportSize({ width: w, height: h });
		await open(page, '/', 'lemon');
		expect(await height(page)).toBeLessThanOrEqual(h / 2 + 1);
		for (const id of ['share', 'directions']) await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
		// The map aims at the middle of what's left between the fruit buttons and the card.
		const chips = (await page.getByTestId('chips').boundingBox())!;
		const sheet = (await page.getByTestId('tree-sheet').boundingBox())!;
		const aim = () =>
			page.evaluate(() => (window as unknown as { __treeAt?: () => { y: number } | null }).__treeAt?.()?.y ?? -1);
		await expect.poll(aim, { timeout: 15_000 }).toBeGreaterThan(chips.y + chips.height + 10);
		await expect.poll(aim).toBeLessThan(sheet.y - 10);
	});

test('a phone: scrolling the card gives it more room', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await open(page);
	expect(await height(page)).toBeLessThanOrEqual(423);
	await page.getByTestId('tree-sheet').hover();
	await page.mouse.wheel(0, 120);
	await expect.poll(() => height(page)).toBeGreaterThan(844 * 0.6);
	await expect(page.getByTestId('panel-close')).toBeInViewport({ ratio: 1 });
});

test('the average sits at the top and leads to the stars', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const db = await fakeApi(page);
	const [id] = await open(page);
	await expect(page.getByTestId('to-rate')).toHaveText('Dar nota');
	db.rows = [{ id: 'a', type: 'tree_review', tree_id: id, rating: 4.5, created_at: '2026-11-10T09:00:00Z' }];
	await page.reload();
	await expect(page.getByTestId('average')).toHaveText('Média: 4,5 em 5 (1 nota)');
	expect((await page.getByTestId('to-rate').boundingBox())!.height).toBeGreaterThanOrEqual(44);
	await page.getByTestId('to-rate').click();
	await expect(page.getByTestId('rate')).toBeFocused();
	await expect(page.getByTestId('rate')).toBeInViewport({ ratio: 1 });
});

test('rare reports wait behind one button', async ({ page }) => {
	await open(page);
	for (const id of ['report-ripe', 'report-picked']) await expect(page.getByTestId(id)).toBeVisible();
	await expect(page.getByTestId('report-gone')).toHaveCount(0);
	await page.getByTestId('report-more').click();
	await expect(page.getByTestId('report-gone')).toBeFocused();
	for (const id of ['report-wrong_species', 'report-not_public']) await expect(page.getByTestId(id)).toBeVisible();
});

test('the picking rules open in full, and closing them returns to the tree', async ({ page }) => {
	await open(page);
	await page.getByTestId('rules').click();
	await expect(page.getByTestId('etiquette')).toBeVisible();
	await page.getByTestId('menu').getByTestId('panel-close').click();
	await expect(page.getByTestId('menu')).toHaveCount(0);
	await expect(page.getByTestId('tree-sheet')).toBeVisible();
	await expect(page.getByTestId('rules')).toBeFocused();
	await page.getByTestId('menu-open').click();
	await expect(page.getByTestId('etiquette')).toHaveCount(0);
});

test('a phone: tapping a tree low on the map moves it above the card', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const at = () =>
		page.evaluate(() => (window as unknown as { __treeAt?: () => { x: number; y: number } | null }).__treeAt?.());
	await open(page, '/', 'lemon');
	// Settled halfway between the fruit buttons and the card.
	await expect.poll(async () => Math.abs(((await at())?.y ?? 0) - 276), { timeout: 15_000 }).toBeLessThan(5);
	const start = (await at())!;
	await page.getByTestId('panel-close').click();
	// Drag the map down, and stop before letting go so it doesn't glide.
	await page.mouse.move(60, 250);
	await page.mouse.down();
	await page.mouse.move(60, 560, { steps: 10 });
	await page.waitForTimeout(400);
	await page.mouse.up();
	await page.waitForTimeout(300);
	await page.mouse.click(start.x, start.y + 310);
	await expect(page.getByTestId('tree-sheet')).toBeVisible();
	await expect.poll(async () => (await at())?.y ?? 999, { timeout: 10_000 }).toBeLessThan(844 / 2 - 10);
});
