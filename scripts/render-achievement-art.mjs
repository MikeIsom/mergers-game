// Renders achievement SVGs to 512 × 512 RGBA PNGs beside them, with Playwright Chromium.
// generate-achievement-art.py uses this when no system Cairo library is available.
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
for (const file of process.argv.slice(2)) {
	const svg = readFileSync(file, "utf8");
	await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${svg}`);
	await page.locator("svg").screenshot({ path: file.replace(/\.svg$/, ".png"), omitBackground: true });
	console.log(`Rendered ${file}`);
}
await browser.close();
