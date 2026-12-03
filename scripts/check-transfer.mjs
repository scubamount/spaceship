import assert from "node:assert/strict"
import { mkdir, readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { chromium } from "playwright-core"

// An ordinary run checks the installed app with no model weights, keys or remote generation.
// --models opts in to both downloads and GPU inference. Its isolated profile survives reruns.
const models = process.argv.includes("--models")
const savedCockpit = process.argv.includes("--saved-cockpit")
const out = resolve(import.meta.dirname, "../.capture/transfer")
const origin = process.env.APP_URL ?? "http://127.0.0.1:4179"
const options = process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: "chrome" }
await mkdir(out, { recursive: true })
const browser = models || savedCockpit ? undefined : await chromium.launch(options)
const context = browser ? await browser.newContext() : await chromium.launchPersistentContext(resolve(out, "browser"), options)
try {
  const page = await context.newPage()
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.setViewportSize({ width: 1280, height: 850 })
  assert.equal((await context.request.get(`${origin}/up`)).status(), 200)
  if (savedCockpit) {
    await page.goto(`${origin}/spaceship/?local=true&plato=tension`)
    await verifyCockpit(page)
  } else await checkLab(page)
  assert.deepEqual(errors, [], "uncaught page errors")
} finally {
  await context.close()
  await browser?.close()
}

async function checkLab(page) {
  await page.goto(origin)
  await page.getByRole("link", { name: "transfer lab" }).waitFor()
  assert.equal(new URL(page.url()).pathname, "/spaceship/")
  if (!models) {
    assert.equal(await page.locator("#mode-toggle b").textContent(), "sim")
    await openFan(page, false)
    await page.locator("#mode-toggle").click()
    assert.equal(await page.locator("#live-keys").isVisible(), true)
    await page.getByRole("button", { name: "abort" }).click()
    await page.locator("#live-keys").waitFor({ state: "hidden" })
    // Inspect a built extra page and return; a blanket SPA fallback would fail this check.
    await page.getByRole("link", { name: "extra", exact: true }).click()
    assert.equal(new URL(page.url()).pathname, "/spaceship/extra/style-1.html")
    assert.notEqual(await page.title(), "Spaceship")
    await page.goBack()
  }
  await page.getByRole("link", { name: "transfer lab" }).click()
  await page.getByRole("heading", { name: "Transfer lab" }).waitFor()
  await page.getByRole("button", { name: "Check the fit", exact: true }).click()
  await page.locator('#fit-status:is([data-state="complete"], [data-state="error"])').waitFor({ timeout: 15_000 })
  assert.equal(await page.locator("#fit-status").getAttribute("data-state"), "complete", await page.locator("#fit-status").innerText())
  await page.screenshot({ path: resolve(out, "lab.png"), fullPage: true })
  if (!models) {
    assert.equal(await page.locator("#results").isVisible(), false)
    const bad = await context.request.post(`${origin}/api/transfer/fit`, { data: { donor: [[1], [2], [3]], recipient: [[0], [0], [0]], direction: [1] } })
    assert.ok(bad.status() >= 400 && bad.status() < 500, `degenerate fit: HTTP ${bad.status()}`)
    await page.setViewportSize({ width: 375, height: 812 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "lab overflows phone viewport")
    await page.screenshot({ path: resolve(out, "lab-mobile.png"), fullPage: true })
    console.log(`Simulator scrub/fan, launch dialog, extra page, Rust health, browser rotation, HTTP ${bad.status()} for a degenerate fit, mobile layout: passed.`)
  } else {
    await page.getByRole("button", { name: "Run model experiment" }).click()
    await page.locator('#run-status:is([data-state="complete"], [data-state="error"])').waitFor({ timeout: 15 * 60_000 })
    assert.equal(await page.locator("#run-status").getAttribute("data-state"), "complete", await page.locator("#run-status").innerText())
    const download = page.waitForEvent("download")
    await page.getByRole("button", { name: "Download JSON report" }).click()
    const reportPath = resolve(out, "result.json")
    await (await download).saveAs(reportPath)
    const report = JSON.parse(await readFile(reportPath, "utf8"))
    assert.ok(report.rank > 0 && report.rank < report.calibration.length)
    assert.ok(report.items.length > 0 && report.items.every((item) => item.tokens.high > 0 && item.tokens.low > 0))
    for (const control of ["native", "mapped", "shuffled"]) {
      const mean = report.items.reduce((sum, { scores }) => sum + (scores[control].positive.gap - scores[control].negative.gap) / 2, 0) / report.items.length
      assert.ok(Math.abs(mean - report.aggregate[control].effect) < 1e-6)
    }
    console.log(`rank ${report.rank}, scale ${report.scale}, ${report.items.length} held-out cases; mean signed effects:`, Object.fromEntries(["native", "mapped", "shuffled"].map(k => [k, report.aggregate[k].effect])))
    await page.screenshot({ path: resolve(out, "result.png"), fullPage: true })
    if (report.mappedNorm > 0) {
      await page.getByRole("button", { name: "Use mapped tension in cockpit" }).click()
      await verifyCockpit(page)
    } else assert.equal(await page.locator("#apply").isDisabled(), true)
    console.log(`Browser report: ${reportPath}`)
  }
}

async function verifyCockpit(page) {
  const badge = page.getByRole("link", { name: "tension: mapped · L8" })
  await badge.waitFor({ timeout: 5 * 60_000 })
  assert.equal(await page.locator("#mode-toggle b").textContent(), "local")
  const witness = await badge.getAttribute("title")
  const measured = /high ([\de.+-]+), low ([\de.+-]+)\. Open/.exec(witness ?? "")
  assert.ok(measured, "missing signed post-inference layer-8 probe")
  const [high, low] = measured.slice(1).map(Number)
  console.log(`Observed recipient layer-8 residual projection: high ${high}, low ${low}.`)
  if (high === 0 && low === 0) console.log("Both interventions were below this probe's resolution.")
  else assert.ok(high > 0 && low < 0, "observed residual shifts did not follow both knob signs")
  await openFan(page, true)
  await page.screenshot({ path: resolve(out, "mapped-cockpit.png") })
  console.log("The visible tension knob requested a nonzero push at layer 8 alone.")
}

async function openFan(page, selectTension) {
  const knob = page.locator("#pointer")
  const text = await page.locator("#text").boundingBox()
  async function scrub(line) {
    const k = await knob.boundingBox()
    await page.mouse.move(k.x + k.width / 2, k.y + k.height / 2)
    await page.mouse.down()
    await page.mouse.move(text.x + text.width * .55, text.y + line * 18, { steps: 12 })
    await page.mouse.up()
  }
  await page.waitForFunction(() => /\+\d{2,}/.test(document.querySelector("#status").textContent), null, { timeout: 60_000 })
  await scrub(6)
  await page.waitForFunction(() => document.querySelector("#text").textContent.trim().length > 12)
  const p = await knob.boundingBox(), x = p.x + p.width / 2, y = p.y + p.height / 2
  await page.mouse.click(x, y)
  await page.mouse.down()
  try {
    const labels = page.locator("#future-hud text").filter({ hasText: /[a-z]{3}/ })
    await labels.first().waitFor({ timeout: selectTension ? 60_000 : 10_000 })
    if (!selectTension) return
    const tension = labels.filter({ hasText: /^tension$/ })
    await tension.waitFor()
    const box = await tension.boundingBox()
    const angle = Math.atan2(box.x + box.width / 2 - x, box.y + box.height / 2 - y)
    const positions = await labels.evaluateAll(nodes => nodes.map(node => {
      const r = node.getBoundingClientRect()
      return [r.x + r.width / 2, r.y + r.height / 2]
    }))
    const axis = Math.atan2(positions.reduce((sum, [a]) => sum + a - x, 0), positions.reduce((sum, [, b]) => sum + b - y, 0))
    await page.mouse.move(x + Math.sin(angle) * 155, y + Math.cos(angle) * 155, { steps: 14 })
    await page.getByRole("button", { name: /future knob, tension:/ }).waitFor()
    await page.mouse.move(x + Math.sin(axis + .75) * 185, y + Math.cos(axis + .75) * 185, { steps: 12 })
  } finally { await page.mouse.up() }
  await page.waitForFunction(() => Number(document.querySelector('[data-field="steering"] b')?.textContent) > 0)
  await page.waitForFunction(() => /\+\d{2,}/.test(document.querySelector("#status").textContent), null, { timeout: 60_000 })
  await scrub(9)
  await page.waitForFunction(() => {
    const nonzero = [...document.querySelectorAll("#inside .layers li")].filter(row => Number(row.style.getPropertyValue("--push")) > 0)
    return nonzero.length === 1 && nonzero[0].querySelector(".num").textContent === "8"
  }, null, { timeout: 60_000 })
}
