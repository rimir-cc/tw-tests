const { test, expect } = require("@playwright/test");
const { waitForTW } = require("./helpers");

// A date field's calendar (kixam/datepicker = Pikaday) over kind's graph-modal create form. Pikaday appends a bound
// calendar to <body> as `.pika-single.is-bound` with its own `.pika-single{z-index:9999}`; the modal's backdrop sits at
// z-index 100000. The datepicker plugin is not in this edition, so the test builds the calendar element Pikaday builds,
// with Pikaday's own rules for it, over the real modal.
const P = "$:/test/kdm/";
const GM = "$:/state/rimir/kind/graph-modal";
const DRAFT = GM + "/draft";
const PIKADAY_CSS = ".pika-single{z-index:9999;display:block;position:relative;color:#333;background:#fff;width:240px;height:200px}"
	+ ".pika-single.is-bound{position:absolute;box-shadow:0 5px 15px -5px rgba(0,0,0,.5)}";

async function sweep(page) {
	await page.evaluate(({ P, GM, DRAFT }) => {
		$tw.wiki.filterTiddlers(`[prefix[${P}]]`).forEach((t) => $tw.wiki.deleteTiddler(t));
		[GM, DRAFT].forEach((t) => $tw.wiki.deleteTiddler(t));
	}, { P, GM, DRAFT });
}

test.describe("kind date field in the create modal", () => {
	test.beforeEach(async ({ page }) => {
		await page.goto("/");
		await waitForTW(page);
		await sweep(page);
	});

	test.afterEach(async ({ page }) => {
		await sweep(page);
	});

	test("the bound date picker calendar lies above the modal and takes the mouse", async ({ page }) => {
		await page.evaluate(({ P }) => {
			$tw.wiki.addTiddler(new $tw.Tiddler({ title: P + "type/kdm-task", "kind.type": "kdm-task",
				"kind.fields": JSON.stringify([{ key: "caption", typed: "text" }, { key: "due", typed: "date" }]) }));
			$tw.rootWidget.invokeActionString(`\\import $:/plugins/rimir/kind/engine\n<$transclude $variable="kind.gm-create" type-tid="${P}type/kdm-task"/>`);
		}, { P });
		const panel = page.locator(".kind-graph-modal-panel");
		await expect(panel).toBeVisible();
		const box = await panel.boundingBox();
		const hit = await page.evaluate(({ css, x, y }) => {
			const style = document.createElement("style");
			style.textContent = css;
			document.head.appendChild(style);
			const cal = document.createElement("div");
			cal.className = "pika-single is-bound";
			cal.style.left = (x - 120) + "px";
			cal.style.top = (y - 100) + "px";
			document.body.appendChild(cal);
			const top = document.elementFromPoint(x, y);
			const over = !!top && cal.contains(top);
			cal.remove();
			style.remove();
			return over;
		}, { css: PIKADAY_CSS, x: box.x + box.width / 2, y: box.y + box.height / 2 });
		expect(hit).toBe(true);
	});
});
