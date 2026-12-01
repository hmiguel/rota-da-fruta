declare global {
	namespace App {}
	/** Full hash of the commit the site was built from, or '' (see vite.config.ts). */
	const __COMMIT__: string;
	/** When that commit was made, ISO 8601 (see vite.config.ts). */
	const __COMMIT_TIME__: string;
}
export {};
