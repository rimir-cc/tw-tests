const { test, expect } = require("@playwright/test");
const { waitForTW, createTiddler, deleteTiddler, navigateToTiddler, wakeOutline } = require("./helpers");

// Outline ranges (Shift-Up/Down, Shift-Click) and Externalize. Tiddlers are named "OLR <test title>".

function frameOf(page, title) {
	return page.locator(`.tc-tiddler-frame[data-tiddler-title="${title}"]`).first();
}

function text(page, title) {
	return page.evaluate((t) => $tw.wiki.getTiddlerText(t), title);
}

async function outlined(page, title) {
	await page.goto("/");
	await waitForTW(page);
	await navigateToTiddler(page, title);
	await wakeOutline(page, title);
	await expect(frameOf(page, title).locator(".rr-ol.rr-ol-awake")).toHaveCount(1);
}

test.describe("outline range", () => {
	let title;
	const extra = [];

	test.beforeEach(async ({}, testInfo) => {
		title = "OLR " + testInfo.title;
		extra.length = 0;
	});

	test.afterEach(async ({ request }) => {
		for(const t of [title].concat(extra)) {
			await deleteTiddler(request, t);
		}
		await deleteTiddler(request, "$:/temp/rimir/outline/selection/" + title);
	});

	test("shift-down frames a range; alt-down moves it; one undo", async ({ page, request }) => {
		await createTiddler(request, title, { text: "a\n\nb\n\nc\n\nd" });
		await outlined(page, title);
		await frameOf(page, title).locator(".rr-ol p", { hasText: "a" }).click();
		await page.keyboard.press("Shift+ArrowDown");
		await page.keyboard.press("Shift+ArrowDown");
		await expect(frameOf(page, title).locator("p.rr-ol-selected")).toHaveCount(3);
		await page.keyboard.press("Alt+ArrowDown");
		await expect.poll(() => text(page, title)).toBe("d\n\na\n\nb\n\nc");
		await expect(frameOf(page, title).locator("p.rr-ol-selected")).toHaveCount(3);
		await page.keyboard.press("Control+z");
		await expect.poll(() => text(page, title)).toBe("a\n\nb\n\nc\n\nd");
		// Shift-Click picks the range up to a sibling
		await frameOf(page, title).locator(".rr-ol p", { hasText: "b" }).click();
		await frameOf(page, title).locator(".rr-ol p", { hasText: "d" }).click({ modifiers: ["Shift"] });
		await expect(frameOf(page, title).locator("p.rr-ol-selected")).toHaveCount(3);
		// No page text selection left behind (it would take over Ctrl-C / Ctrl-X)
		expect(await page.evaluate(() => window.getSelection().isCollapsed)).toBe(true);
		await page.keyboard.press("Escape");
		await expect(frameOf(page, title).locator("p.rr-ol-selected")).toHaveCount(1);
	});

	test("a band marks what the selection takes along: a heading's section, both sections of a heading range", async ({ page, request }) => {
		await createTiddler(request, title, { text: "! H\n\nx\n\n* a\n** a1\n* b\n\n! I\n\nz\n\n! J\n\nw" });
		await outlined(page, title);
		const frame = frameOf(page, title), band = frame.locator(".rr-ol-carry-band");
		const box = (loc) => loc.boundingBox();
		// A plain block takes nothing along: no band
		await frame.locator(".rr-ol p", { hasText: "x" }).click();
		await expect(band).toBeHidden();
		// A heading: from the heading to the end of its section, not into the next one
		await frame.locator(".rr-ol h1", { hasText: "H" }).click();
		await expect(band).toBeVisible();
		let b = await box(band);
		const h = await box(frame.locator(".rr-ol h1", { hasText: "H" }));
		const a1 = await box(frame.locator(".rr-ol li li", { hasText: "a1" }));
		let next = await box(frame.locator(".rr-ol h1", { hasText: "I" }));
		expect(b.y).toBeLessThanOrEqual(h.y);
		expect(b.y + b.height).toBeGreaterThanOrEqual(a1.y + a1.height);
		expect(b.y + b.height).toBeLessThanOrEqual(next.y);
		// A range of two headings: one band over both sections, up to the third heading
		await page.keyboard.press("Shift+ArrowDown");
		await expect(frame.locator("h1.rr-ol-selected")).toHaveCount(2);
		b = await box(band);
		const z = await box(frame.locator(".rr-ol p", { hasText: "z" }));
		next = await box(frame.locator(".rr-ol h1", { hasText: "J" }));
		expect(b.y + b.height).toBeGreaterThanOrEqual(z.y + z.height);
		expect(b.y + b.height).toBeLessThanOrEqual(next.y);
		// A bullet with a sub-item gets the band too; Escape clears the selection and the band
		await frame.locator(".rr-ol li", { hasText: "a" }).first().click({ position: { x: 5, y: 5 } });
		await expect(band).toBeVisible();
		b = await box(band);
		const sub = await box(frame.locator(".rr-ol li li", { hasText: "a1" }));
		const sibling = await box(frame.locator(".rr-ol li", { hasText: /^b$/ }));
		expect(b.y + b.height).toBeGreaterThanOrEqual(sub.y + sub.height);
		expect(b.y + b.height).toBeLessThanOrEqual(sibling.y + 3);
		await page.keyboard.press("Escape");
		await expect(band).toBeHidden();
	});

	test("externalize a paragraph: it renders in place from its new tiddler", async ({ page, request }) => {
		await createTiddler(request, title, { text: "a\n\nb\n\nc" });
		await outlined(page, title);
		await frameOf(page, title).locator(".rr-ol p", { hasText: "b" }).click();
		await page.keyboard.press("Alt+Enter");
		await frameOf(page, title).locator(".rr-ol-menu-item", { hasText: "Externalize" }).click();
		await expect.poll(() => text(page, title)).toMatch(/^a\n\n\{\{.*\/parts\/part\d+\}\}\n\nc$/);
		const part = /\{\{(.*)\}\}/.exec(await text(page, title))[1];
		extra.push(part);
		expect(part.indexOf(title + "/parts/part")).toBe(0);
		expect(await text(page, part)).toBe("b");
		await expect(frameOf(page, title).locator(".rr-ol p")).toHaveText(["a", "b", "c"]);
		// The reference is selected, with the orange frame
		await expect(frameOf(page, title).locator(".rr-ol-selected")).toHaveCSS("outline-color", "rgb(232, 128, 12)");
	});

	test("externalize sub-items: they render nested in their parent, before its remaining sub-item", async ({ page, request }) => {
		const part = title + "/parts/part1";
		extra.push(part);
		await createTiddler(request, title, { text: "* a\n** a1\n** a2\n** a3\n* b" });
		await outlined(page, title);
		await frameOf(page, title).locator(".rr-ol li li", { hasText: "a1" }).click();
		await page.keyboard.press("Shift+ArrowDown");
		await page.keyboard.press("Alt+Enter");
		await frameOf(page, title).locator(".rr-ol-menu-item", { hasText: "Externalize" }).click();
		await expect.poll(() => text(page, title)).toBe("* a <$transclude $tiddler=\"" + part + "\" $mode=\"block\"/>\n** a3\n* b");
		expect(await text(page, part)).toBe("* a1\n* a2");
		await expect(frameOf(page, title).locator(".rr-ol li li")).toHaveText(["a1", "a2", "a3"]);
		// Same structure as before: two top-level bullets; a's nested lists hold a1, a2 (transcluded) and then a3
		await expect(frameOf(page, title).locator(".rr-ol > ul > li")).toHaveCount(2);
		await expect(frameOf(page, title).locator(".rr-ol > ul > li").first().locator(":scope > ul > li")).toHaveText(["a1", "a2", "a3"]);
	});

	test("ctrl-z after externalize deletes the new part; inline from the block menu puts sub-items back and deletes the part", async ({ page, request }) => {
		const part = title + "/parts/part1";
		extra.push(part);
		const original = "* a\n** a1\n** a2\n** a3\n* b";
		await createTiddler(request, title, { text: original });
		await outlined(page, title);
		const externalize = async () => {
			await frameOf(page, title).locator(".rr-ol li li", { hasText: "a1" }).click();
			await page.keyboard.press("Shift+ArrowDown");
			await page.keyboard.press("Alt+Enter");
			await frameOf(page, title).locator(".rr-ol-menu-item", { hasText: "Externalize" }).click();
			await expect.poll(() => text(page, part)).toBe("* a1\n* a2");
		};
		const exists = () => page.evaluate((t) => $tw.wiki.tiddlerExists(t), part);
		await externalize();
		await page.keyboard.press("Control+z");
		await expect.poll(() => text(page, title)).toBe(original);
		await expect.poll(exists).toBe(false);
		// Again, then Inline on the parent bullet
		await externalize();
		await frameOf(page, title).locator("[data-ol-part] li", { hasText: "a2" }).click();
		await page.keyboard.press("Alt+Enter");
		await frameOf(page, title).locator(".rr-ol-menu-item", { hasText: "Inline" }).click();
		await expect.poll(() => text(page, title)).toBe(original);
		await expect.poll(exists).toBe(false);
		await expect(frameOf(page, title).locator("[data-ol-part]")).toHaveCount(0);
		// Undo brings the part and its reference back
		await page.keyboard.press("Control+z");
		await expect.poll(() => text(page, part)).toBe("* a1\n* a2");
		await expect(frameOf(page, title).locator(".rr-ol li li")).toHaveText(["a1", "a2", "a3"]);
		// The browser saves the part it brought back: wait for that save, so the cleanup's delete comes after it
		await expect.poll(async () => (await request.get(`/recipes/default/tiddlers/${encodeURIComponent(part)}`)).status()).toBe(200);
	});

	test("a bullet that is only a transclusion has the orange frame", async ({ page, request }) => {
		const other = title + " other";
		extra.push(other);
		await createTiddler(request, other, { text: "o" });
		await createTiddler(request, title, { text: "* {{" + other + "}}\n* b" });
		await outlined(page, title);
		await frameOf(page, title).locator(".rr-ol li").first().click();
		await expect(frameOf(page, title).locator("li.rr-ol-selected")).toHaveCSS("outline-color", "rgb(232, 128, 12)");
		// Enter edits the bullet's line, Shift-Enter opens the transcluded tiddler in an overlay
		await page.keyboard.press("Enter");
		await expect(frameOf(page, title).locator(".rr-ol-editor-host textarea")).toHaveValue("{{" + other + "}}");
		await page.keyboard.press("Escape");
		await page.keyboard.press("Shift+Enter");
		extra.push("$:/temp/rimir/outline/selection/" + other);
		await expect(frameOf(page, title).locator(`.rr-ol-overlay .rr-ol.rr-ol-awake[data-ol-tiddler="${other}"]`)).toHaveCount(1);
	});
});
