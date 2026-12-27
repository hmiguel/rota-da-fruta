declare global {
	namespace App {}
	/** Full hash of the commit the site was built from, or '' (see vite.config.ts). */
	const __COMMIT__: string;
	/** When that commit was made, ISO 8601 (see vite.config.ts). */
	const __COMMIT_TIME__: string;
	/** Public key of the bot check, or '' when the site is built without sending (see vite.config.ts). */
	const __TURNSTILE_SITE_KEY__: string;
}
export {};
