import { sveltekit } from '@sveltejs/kit/vite';
import { execSync } from 'node:child_process';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { localApi } from './api/vite-plugin.ts';

/** The commit being built: Cloudflare sets it, otherwise ask git. Empty when neither knows. */
function commit(): string {
	const known = process.env.WORKERS_CI_COMMIT_SHA || process.env.CF_PAGES_COMMIT_SHA;
	if (known) return known;
	try {
		return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
			.toString()
			.trim();
	} catch {
		return '';
	}
}

/** When that commit was made (ISO 8601), for the calendar version. Falls back to the build time. */
function commitTime(): string {
	try {
		return execSync('git log -1 --format=%cI HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
			.toString()
			.trim();
	} catch {
		return new Date().toISOString();
	}
}

export default defineConfig(({ mode }) => {
	// Optional: without them the site works, but nothing can be sent. Unit tests always run without.
	const env = mode === 'test' ? {} : loadEnv(mode, process.cwd(), ['PUBLIC_', 'SUPABASE_', 'TURNSTILE_']);
	return {
		plugins: [localApi(env), sveltekit()],
		define: {
			__COMMIT__: JSON.stringify(commit()),
			__COMMIT_TIME__: JSON.stringify(commitTime()),
			// Everything here ends up in the browser: never the other settings, which are for the API.
			__TURNSTILE_SITE_KEY__: JSON.stringify(env.PUBLIC_TURNSTILE_SITE_KEY ?? '')
		},
		test: {
			include: [
				'src/**/*.test.ts',
				'scripts/**/*.test.ts',
				'supabase/**/*.test.ts',
				'api/**/*.test.ts',
				'worker/**/*.test.ts'
			]
		}
	};
});
