const { test, expect } = require("@playwright/test");
const { waitForTW } = require("./helpers");

// A ref pill's label opens the referenced tiddler (field-input.tid): in the field bar popup
// (which then closes), the inline cell and the editor's graph-modal form. The × still removes.
const P = "$:/test/krp/";
const HOST = P + "Task";
const STATES = ["$:/state/rimir/kind/edit-mode/" + HOST, "$:/state/rimir/kind/graph-modal", "$:/state/rimir/kind/graph-modal/draft"];

async function sweep(page) {
	await page.evaluate(({ P, HOST, STATES }) => {
		$tw.wiki.filterTiddlers(`[prefix[${P}]] [prefix[${HOST}/kind-streambar/]]`).forEach((t) => $tw.wiki.deleteTiddler(t));
		STATES.forEach((t) => $tw.wiki.deleteTiddler(t));
		$tw.wiki.addTiddler({ title: "$:/StoryList", list: [] });
	}, { P, HOST, STATES });
}

async function setup(page) {
	await page.evaluate(({ P, HOST }) => {
		$tw.wiki.addTiddler(new $tw.Tiddler({ title: P + "type/krp-person", "kind.type": "krp-person", "kind.fields": "[]" }));
		$tw.wiki.addTiddler(new $tw.Tiddler({
			title: P + "type/krp-task", "kind.type": "krp-task", "kind.stream-fields": "owner people",
			"kind.fields": JSON.stringify([
				{ key: "owner", typed: "ref", "ref-types": ["krp-person"] },
				{ key: "people", typed: "ref", cardinality: "multi", "ref-types": ["krp-person"] },
			]),
		}));
		["Anna", "Ben"].forEach((n) => $tw.wiki.addTiddler(new $tw.Tiddler({ title: P + n, "kind.type": "krp-person", caption: n + " C" })));
		$tw.wiki.addTiddler(new $tw.Tiddler({ title: HOST, "kind.type": "krp-task", owner: P + "Anna", people: `[[${P}Anna]] [[${P}Ben]]` }));
		$tw.wiki.addTiddler({ title: "$:/StoryList", list: [HOST] });
	}, { P, HOST });
}

const story = (page) => page.evaluate(() => $tw.wiki.getTiddlerList("$:/StoryList"));
const bar = (page) => page.locator(`.tc-tiddler-frame[data-tiddler-title="${HOST}"] .kind-field-bar`);

test.describe("kind ref pill opens its tiddler", () => {
	test.beforeEach(async ({ page }) => {
		await page.goto("/");
		await waitForTW(page);
		await sweep(page);
		await setup(page);
		await expect(bar(page)).toBeVisible();
	});

	test.afterEach(async ({ page }) => {
		await sweep(page);
	});

	test("popup: clicking the pill opens the tiddler and closes the popup", async ({ page }) => {
		await bar(page).locator(".kind-field-cell button").first().click();
		const popup = page.locator(".kind-field-popup");
		await expect(popup.locator(".kind-pill-open")).toHaveText("Anna C");
		await popup.locator(".kind-pill-open").click();
		await expect.poll(() => story(page)).toContain(P + "Anna");
		await expect(popup).toHaveCount(0);
		expect(await page.evaluate((h) => $tw.wiki.getTiddler(h).fields.owner, HOST)).toBe(P + "Anna");
	});

	test("inline: a multi pill opens its tiddler, × still removes", async ({ page }) => {
		await bar(page).locator(".kind-mode-toggle").click();
		const pills = bar(page).locator(".kind-pill-row .kind-pill");
		await expect(pills).toHaveCount(2);
		await pills.nth(1).locator(".kind-pill-open").click();
		await expect.poll(() => story(page)).toContain(P + "Ben");
		expect(await page.evaluate((h) => $tw.wiki.getTiddlerList(h, "people"), HOST)).toEqual([P + "Anna", P + "Ben"]);
		await pills.nth(0).locator(".kind-pill-x").click();
		await expect.poll(() => page.evaluate((h) => $tw.wiki.getTiddlerList(h, "people"), HOST)).toEqual([P + "Ben"]);
		await expect.poll(() => story(page)).not.toContain(P + "Anna");
	});
});
