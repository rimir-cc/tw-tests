const { test, expect } = require("@playwright/test");
const { waitForTW, createTiddler, deleteTiddler, navigateToTiddler, wakeOutline } = require("./helpers");

// kind-outline-port: Externalize as <kind> from outline's block menu, the label on the typed part, kind's bar in the
// part overlay. The kind key is unique to this spec; the config that offers it is page-local (workers share one server).

const KINDS = "$:/config/rimir/kind-outline-port/externalize-kinds";

function frameOf(page, title) {
	return page.locator(`.tc-tiddler-frame[data-tiddler-title="${title}"]`).first();
}

function text(page, title) {
	return page.evaluate((t) => $tw.wiki.getTiddlerText(t), title);
}

// Offer only this spec's kind, in this page only (its PUT never reaches the shared server)
async function kindsHere(page, value) {
	await page.route((url) => decodeURIComponent(url.pathname).endsWith("/tiddlers/" + KINDS), (route) => {
		if(route.request().method() !== "PUT") {
			return route.continue();
		}
		return route.fulfill({ status: 204, headers: { Etag: '"default/' + encodeURIComponent(KINDS) + '/1:"' } });
	});
	await page.evaluate(([t, v]) => $tw.wiki.addTiddler({ title: t, text: v }), [KINDS, value]);
}

test.describe("kind-outline-port", () => {
	const host = "KOP meeting", kindTid = "KOP kind koptask", part = "KOP decide budget",
		fieldHost = "KOP fields host", fieldPart = "KOP fields part";

	test.beforeEach(async ({ request }) => {
		await createTiddler(request, kindTid, {
			"kind.type": "koptask", "kind.caption": "KOP Task", "kind.stream-fields": "status remark",
			"kind.title-formula": "[get[caption]addprefix[KOP ]]",
			"kind.fields": JSON.stringify([{ key: "status", typed: "enum", options: ["open", "done"], default: "[[open]]" },
				{ key: "parent", typed: "ref" }, { key: "remark", typed: "text", caption: "Remark" }])
		});
		await createTiddler(request, host, { text: "* Budget\n** decide budget\n*** ask Anna\n** review hiring" });
	});

	test.afterEach(async ({ request }) => {
		for(const t of [host, kindTid, part, fieldHost, fieldPart, "$:/temp/rimir/outline/selection/" + host,
			"$:/temp/rimir/outline/selection/" + fieldHost]) {
			await deleteTiddler(request, t);
		}
	});

	test("the overlay bar's fields take the mouse and keys: click into a field and type", async ({ page, request }) => {
		await createTiddler(request, fieldPart, { text: "x", "kind.type": "koptask", caption: "x", status: "open", remark: "old" });
		await createTiddler(request, fieldHost, { text: "p\n\n{{" + fieldPart + "}}" });
		await page.goto("/");
		await waitForTW(page);
		await navigateToTiddler(page, fieldHost);
		await wakeOutline(page, fieldHost);
		const frame = frameOf(page, fieldHost);
		await frame.locator(".rr-ol p", { hasText: "p" }).first().click();
		await page.keyboard.press("ArrowDown");
		await page.keyboard.press("Shift+Enter");
		const bar = frame.locator(".rr-ol-overlay .rr-ol-overlay-bar");
		await bar.locator(".kind-field-cell button", { hasText: "old" }).click();
		const input = bar.locator(".kind-field-popup input").first();
		await expect(input).toBeVisible();
		// A second click into the field keeps it focused; typing goes into it, not to the outline
		await input.click();
		await page.keyboard.press("Control+a");
		await page.keyboard.type("hello");
		await page.keyboard.press("Tab");
		await expect.poll(() => page.evaluate((t) => $tw.wiki.getTiddler(t).fields.remark, fieldPart)).toBe("hello");
		await expect.poll(async () => (await page.request.get(`/recipes/default/tiddlers/${encodeURIComponent(fieldPart)}`)).status()).toBe(200);
	});

	test("the overlay's port circle sits on its right border and shows while the mouse is over the overlay", async ({ page, request }) => {
		await createTiddler(request, fieldPart, { text: "body of the part\n\nsecond line", "kind.type": "koptask", caption: "x", status: "open" });
		await createTiddler(request, fieldHost, { text: "p\n\n{{" + fieldPart + "}}" });
		await page.goto("/");
		await waitForTW(page);
		await navigateToTiddler(page, fieldHost);
		await wakeOutline(page, fieldHost);
		const frame = frameOf(page, fieldHost);
		await frame.locator(".rr-ol p", { hasText: "p" }).first().click();
		await page.keyboard.press("ArrowDown");
		await page.keyboard.press("Shift+Enter");
		const overlay = frame.locator(".rr-ol-overlay").first();
		const handle = overlay.locator(".ports-handle--overlay");
		await expect(handle).toHaveCount(1);
		await page.mouse.move(1, 1);
		await expect.poll(() => handle.evaluate((h) => getComputedStyle(h).opacity)).toBe("0");
		// Anywhere over the overlay's body, far from the handle
		await overlay.locator("p[data-ol-id]", { hasText: "second line" }).hover({ position: { x: 5, y: 5 } });
		await expect.poll(() => handle.evaluate((h) => getComputedStyle(h).opacity)).toBe("1");
		const [box, ring] = await Promise.all([overlay.boundingBox(), handle.locator(".ports-ring").boundingBox()]);
		expect(Math.abs(ring.x + ring.width / 2 - (box.x + box.width))).toBeLessThan(4);
	});

	test("externalize a bullet as a kind: an instance through kind, the label in the note, kind's bar in the overlay", async ({ page }) => {
		await page.goto("/");
		await waitForTW(page);
		await kindsHere(page, "koptask");
		await navigateToTiddler(page, host);
		await wakeOutline(page, host);
		const frame = frameOf(page, host);
		await frame.locator(".rr-ol li li", { hasText: "decide budget" }).first().click({ position: { x: 20, y: 5 } });
		await page.keyboard.press("Alt+Enter");
		await frame.locator(".rr-ol-menu-item", { hasText: "Externalize as KOP Task" }).click();
		await expect.poll(() => text(page, host)).toBe("* Budget\n** <$transclude $tiddler=\"" + part + "\" $mode=\"block\"/>\n** review hiring");
		const fields = await page.evaluate((t) => $tw.wiki.getTiddler(t) && $tw.wiki.getTiddler(t).fields, part);
		expect(fields["kind.type"]).toBe("koptask");
		expect(fields.caption).toBe("decide budget");
		expect(fields.status).toBe("open");
		expect(fields.parent).toBe(host);
		expect(fields.text).toBe("decide budget\n\n* ask Anna");
		// The note reads as before: the bullet's text without paragraph margins, its sub-bullet below
		await expect(frame.locator(".rr-ol li li").first()).toContainText("decide budget");
		const margins = await frame.locator(".rr-ol li li > p").first().evaluate((p) => getComputedStyle(p).marginTop + " " + getComputedStyle(p).marginBottom);
		expect(margins).toBe("0px 0px");
		// The label shows the kind and its stream-field value
		await expect(frame.locator(".rr-ol-part-label")).toHaveText(/KOP Task · open/);
		// Shift-Enter: the overlay's title bar has kind's field bar
		await frame.locator(".rr-ol li li", { hasText: "decide budget" }).first().click({ position: { x: 20, y: 5 } });
		await page.keyboard.press("Shift+Enter");
		await expect(frame.locator(".rr-ol-overlay .rr-ol-overlay-bar .kind-field-bar")).toHaveCount(1);
		// Wait for the browser's save of the instance, so the cleanup's delete comes after it
		await expect.poll(async () => (await page.request.get(`/recipes/default/tiddlers/${encodeURIComponent(part)}`)).status()).toBe(200);
	});
});
