const { defineConfig } = require("@playwright/test");
const path = require("path");

const WORK_FOCUS = /(^|[\\/])(kind-)?work-focus\.spec\.js$/;
// filesystem-watcher writes files under pw-edition/tiddlers; its system-tiddler test makes the server create
// alerts/filesystem-watcher-reload, a synced alert that every page loaded meanwhile shows over its tiddlers
const FILESYSTEM_WATCHER = /(^|[\\/])filesystem-watcher\.spec\.js$/;

module.exports = defineConfig({
	testDir: "./tests/e2e",
	timeout: 30000,
	retries: 1,
	workers: 4,
	use: {
		baseURL: "http://localhost:9091",
		// fresh context per test — isolated localStorage
		storageState: undefined,
	},
	projects: [
		{
			name: "chromium",
			use: { browserName: "chromium" },
			testIgnore: [WORK_FOCUS, FILESYSTEM_WATCHER],
		},
		{
			// work-focus specs share synced state (ring config, mutes, area tags, kind-work-focus/me)
			// through the one pw-edition server: never run two of them at the same time
			name: "work-focus",
			use: { browserName: "chromium" },
			testMatch: WORK_FOCUS,
			workers: 1,
		},
		{
			// After all others, so no other test's page picks up its reload alert. Skipped when a test before it
			// fails (not when one is only flaky); a single spec run (pwwiki.sh <spec>) skips the dependencies
			name: "filesystem-watcher",
			use: { browserName: "chromium" },
			testMatch: FILESYSTEM_WATCHER,
			dependencies: ["chromium", "work-focus"],
		},
	],
	webServer: {
		command: "npx tiddlywiki pw-edition --listen port=9091 host=127.0.0.1",
		port: 9091,
		reuseExistingServer: false,
		timeout: 15000,
		env: {
			// Absolute path — see comment in testwiki.sh re path.resolve()
			// consistency for cross-tree refs in tiddlywiki.files specs.
			TIDDLYWIKI_PLUGIN_PATH: path.resolve(__dirname, "../dev-wiki/plugins"),
		},
	},
});
