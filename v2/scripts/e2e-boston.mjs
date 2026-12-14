/** Run against a production build. Uses a new browser context and a local save. */
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const base = process.argv[2] || "http://127.0.0.1:3000";
const engine = process.env.PW_BROWSER === "webkit" ? webkit : chromium;
const browser = await engine.launch({
  executablePath: engine === chromium ? process.env.PW_CHROMIUM || undefined : undefined,
});

try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("response", response => {
    if (response.status() >= 400 && response.url().includes("/teams/")) errors.push(response.url());
  });
  const start = async city => {
    await page.goto(base + "/new", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: city }).click();
    await page.getByRole("button", { name: /Advanced/ }).click();
    await page.getByPlaceholder("Leave blank for a random league").fill("1635896769");
    await page.getByRole("button", { name: /Start Franchise/i }).click();
    await page.locator(".club-hub").waitFor();
  };
  const face = locator => locator.evaluate(el => el.style.backgroundImage + el.style.backgroundPosition);
  await start(/Minutemen/);
  await page.locator(".club-art img").evaluate(img => img.decode());
  const qb = page.locator(".bos-lineup a").first();
  const portrait = await face(qb.locator(".bos-portrait"));
  await page.getByRole("button", { name: "Start the Season" }).click();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await page.locator(".bos-matchup").waitFor();
  assert.equal(await page.locator(".bos-sides strong").count(), 2);
  for (const width of [1440, 900, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  }
  await page.locator(".bos-inbox-link").click();
  await page.waitForFunction(() => {
    const y = document.querySelector("#inbox").getBoundingClientRect().top;
    return y >= 56 && y < innerHeight / 2;
  });
  await qb.click();
  await page.waitForURL("**/player/*");
  assert.equal(await face(page.locator(".bos-portrait").first()), portrait);
  await page.goto(base + "/roster", { waitUntil: "networkidle" });
  const faces = await page.locator(".bos-portrait").evaluateAll(nodes =>
    nodes.map(el => el.style.backgroundImage + el.style.backgroundPosition));
  assert.equal(new Set(faces).size, 53, "opening roster should have 53 distinct portraits");
  await start(/San Diego/);
  assert.equal(await page.locator(".bos-hub, .bos-portrait, .bos-matchup").count(), 0);
  assert.deepEqual(errors, []);
  console.log(engine.name(), "Boston portraits, matchup, responsive layout and other-club fallback passed");
} finally {
  await browser.close();
}
