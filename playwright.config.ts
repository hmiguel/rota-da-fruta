import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: 'e2e',
	timeout: 30_000,
	use: {
		baseURL: 'http://localhost:4173',
		viewport: { width: 390, height: 844 },
		timezoneId: 'Europe/Lisbon',
		hasTouch: true
	},
	webServer: {
		command: 'npm run build && npm run preview',
		// e2e/fixtures.ts answers for the API. Empty settings, over any in .env, so tests never reach a real database.
		env: {
			PUBLIC_TURNSTILE_SITE_KEY: 'test',
			SUPABASE_URL: '',
			SUPABASE_PUBLISHABLE_KEY: '',
			SUPABASE_SECRET_KEY: '',
			TURNSTILE_SECRET_KEY: ''
		},
		port: 4173,
		reuseExistingServer: !process.env.CI
	}
});
