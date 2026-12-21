const { test, expect } = require("@playwright/test");
const { waitForTW, createTiddler, deleteTiddler, navigateToTiddler, wakeOutline } = require("./helpers");

// md-bridge: Copy as markdown (view toolbar), Paste markdown (editor toolbar, with its fallback field).
// Tiddlers are named "MDB <test title>".

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

function frameOf(page, title) {
	return page.locator(`.tc-tiddler-frame[data-tiddler-title="${title}"]`).first();
}

function draftText(page, title) {
	return page.evaluate((t) => $tw.wiki.getTiddlerText("Draft of '" + t + "'"), title);
}

async function editing(page, title) {
	await page.goto("/");
	await waitForTW(page);
	await navigateToTiddler(page, title);
	await frameOf(page, title).locator("button.tc-btn-\\%24\\%3A\\%2Fcore\\%2Fui\\%2FButtons\\%2Fedit").click();
	await expect(page.locator(`.tc-tiddler-frame[data-tiddler-title="Draft of '${title}'"]`)).toHaveCount(1);
}

test.describe("md-bridge", () => {
	let title;

	test.beforeEach(async ({}, testInfo) => {
		title = "MDB " + testInfo.title;
	});

	test.afterEach(async ({ request }) => {
		await deleteTiddler(request, title);
		await deleteTiddler(request, "Draft of '" + title + "'");
		await deleteTiddler(request, "$:/temp/rimir/md-bridge/paste");
		await deleteTiddler(request, "$:/temp/rimir/outline/selection/" + title);
	});

	test("copy as markdown copies the tiddler converted", async ({ page, request }) => {
		await createTiddler(request, title, { text: "! A\n\n* a\n** b" });
		await page.goto("/");
		await waitForTW(page);
		await navigateToTiddler(page, title);
		// (TiddlyWiki copies with execCommand, which headless Chromium does not pass to the clipboard: catch the text)
		await page.evaluate(() => {
			const copy = $tw.utils.copyToClipboard;
			$tw.utils.copyToClipboard = function(text, options) { window.__copied = text; return copy.call(this, text, options); };
		});
		await frameOf(page, title).locator(".rr-mdb-copy").click();
		await expect.poll(() => page.evaluate(() => window.__copied)).toBe("# A\n\n- a\n  - b");
		// A markdown tiddler is copied as it is
		await page.evaluate((t) => $tw.wiki.addTiddler({title: t, type: "text/x-markdown", text: "**md** ''as is''"}), title);
		await frameOf(page, title).locator(".rr-mdb-copy").click();
		await expect.poll(() => page.evaluate(() => window.__copied)).toBe("**md** ''as is''");
	});

	test("outline: ctrl-c copies markdown, ctrl-shift-v pastes markdown, the key overview lists it", async ({ page, request }) => {
		await createTiddler(request, title, { text: "para\n\n* a\n** a1" });
		await page.goto("/");
		await waitForTW(page);
		await navigateToTiddler(page, title);
		await wakeOutline(page, title);
		const frame = frameOf(page, title);
		await frame.locator(".rr-ol li").first().click({ position: { x: 30, y: 5 } });
		await page.keyboard.press("Control+c");
		await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("- a\n  - a1");
		await page.evaluate(() => navigator.clipboard.writeText("## H\n\n- x"));
		await frame.locator(".rr-ol p").click();
		await page.evaluate(() => document.addEventListener("paste", (e) => { window.__pasteTarget = e.target.className; }, true));
		await page.keyboard.press("Control+Shift+v");
		// (converted; the heading's level adapted to the paste place like any pasted heading)
		await expect.poll(() => page.evaluate((t) => $tw.wiki.getTiddlerText(t), title)).toContain("! H");
		expect(await page.evaluate((t) => $tw.wiki.getTiddlerText(t), title)).toContain("* x");
		// The paste went through the hidden field: gone again, the keyboard back on the outline
		expect(await page.evaluate(() => window.__pasteTarget)).toBe("rr-ol-paste-catcher");
		await expect(page.locator(".rr-ol-paste-catcher")).toHaveCount(0);
		expect(await page.evaluate(() => document.activeElement.classList.contains("rr-ol"))).toBe(true);
		await page.keyboard.press("?");
		await expect(frame.locator(".rr-ol-help")).toContainText("paste markdown after the selected block");
	});

	test("outline: ctrl-shift-v without a paste event from the browser (as in Firefox) reads the clipboard itself", async ({ page, request }) => {
		await createTiddler(request, title, { text: "para\n\nend" });
		await page.goto("/");
		await waitForTW(page);
		await navigateToTiddler(page, title);
		await wakeOutline(page, title);
		const frame = frameOf(page, title);
		await frame.locator(".rr-ol p", { hasText: "para" }).click();
		await page.evaluate(() => navigator.clipboard.writeText("- **Time bookings:** per person\n- **Status:** each booking"));
		// A synthetic keydown: the browser fires no paste event after it, like Firefox for Ctrl-Shift-V
		await frame.locator(".rr-ol.rr-ol-awake").evaluate((el) => el.dispatchEvent(new KeyboardEvent("keydown",
			{ key: "V", keyCode: 86, ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })));
		await expect.poll(() => page.evaluate((t) => $tw.wiki.getTiddlerText(t), title))
			.toBe("para\n\n* ''Time bookings:'' per person\n* ''Status:'' each booking\n\nend");
	});

	test("paste markdown inserts the clipboard converted", async ({ page, request }) => {
		await createTiddler(request, title, { text: "" });
		await editing(page, title);
		await page.evaluate(() => navigator.clipboard.writeText("## H\n\n- x"));
		const draft = page.locator(`.tc-tiddler-frame[data-tiddler-title="Draft of '${title}'"]`);
		await draft.locator(".rr-mdb-paste").click();
		await expect.poll(() => draftText(page, title)).toContain("!! H\n\n* x");
		// The dropdown closed again
		await expect(draft.locator(".rr-mdb-paste-field")).toHaveCount(0);
	});

	test("without clipboard access the dropdown field converts what is pasted into it", async ({ page, request }) => {
		await createTiddler(request, title, { text: "" });
		await editing(page, title);
		await page.evaluate(() => { navigator.clipboard.readText = () => Promise.reject(new Error("denied")); });
		const draft = page.locator(`.tc-tiddler-frame[data-tiddler-title="Draft of '${title}'"]`);
		await draft.locator(".rr-mdb-paste").click();
		const field = draft.locator("textarea.rr-mdb-paste-field");
		await expect(field).toBeVisible();
		await field.fill("**b**");
		await draft.locator(".rr-mdb-paste-insert").click();
		await expect.poll(() => draftText(page, title)).toContain("''b''");
		await expect(field).toHaveCount(0);
	});
});
