import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const total = async (page: Page) => Number((await page.getByTestId('visible-count').textContent())!.match(/^\d+/)![0]);
async function openSettings(page: Page) {
	await page.getByTestId('menu-open').click();
	await page.getByTestId('settings-open').click();
}

test('a fruit unticked in settings leaves the map for good, until it is ticked again', async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 640 });
	await page.goto('/');
	const olive = page.getByTestId('chip-olive');
	await expect(olive).toBeVisible();
	const before = await total(page);
	const olives = Number(await olive.locator('.n').textContent());

	await openSettings(page);
	const box = page.getByRole('checkbox', { name: 'Azeitona' });
	await expect(box).toBeChecked();
	const row = page.getByTestId('show-olive');
	expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
	await row.click();
	await expect(box).not.toBeChecked();
	await page.keyboard.press('Escape');
	await expect(olive).toHaveCount(0);
	expect(await total(page)).toBe(before - olives);

	await page.reload();
	await expect(page.getByTestId('chip-orange')).toBeVisible();
	await expect(olive).toHaveCount(0);
	expect(page.url()).not.toContain('fruta=');

	await openSettings(page);
	await expect(box).not.toBeChecked();
	await box.focus();
	await page.keyboard.press('Space');
	await page.keyboard.press('Escape');
	await expect(olive).toBeVisible();
	expect(await total(page)).toBe(before);
});

test('a link to a hidden fruit still shows it, and hiding a chosen fruit unchooses it', async ({ page }) => {
	await page.goto('/');
	await openSettings(page);
	await page.getByTestId('show-olive').click();
	await page.goto('/?fruta=azeitona');
	const olive = page.getByTestId('chip-olive');
	await expect(olive).toHaveAttribute('aria-pressed', 'true');
	expect(await total(page)).toBeGreaterThan(0);
	await page.getByTestId('chip-all').click();
	await expect(olive).toHaveCount(0);

	await page.getByTestId('chip-orange').click();
	await openSettings(page);
	await page.getByTestId('show-orange').click();
	await page.keyboard.press('Escape');
	await expect(page.getByTestId('chip-all')).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByTestId('chip-orange')).toHaveCount(0);
});

test('fruits can be hidden from a fruit page too', async ({ page }) => {
	await page.goto('/fruta/figo');
	await openSettings(page);
	await page.getByTestId('show-olive').click();
	await page.goto('/');
	await expect(page.getByTestId('chip-orange')).toBeVisible();
	await expect(page.getByTestId('chip-olive')).toHaveCount(0);
});
