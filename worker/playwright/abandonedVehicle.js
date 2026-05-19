import { chromium } from 'playwright';

// Drives a real Chromium against the stub form, fills it, submits, and waits
// for the receipt page to render. Returns the captured case ID or throws.
//
// In production the URL would be the actual gov form. The script's shape
// (locator + fill + submit + wait-for-confirmation) stays the same; only the
// selectors change. When a form drifts, an agent (Claude / Nova Act) can be
// invoked one-off to regenerate this file from the live page.
export async function submitAbandonedVehicleReport({ formUrl, fields, logger = console }) {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const started = Date.now();

  try {
    logger.log(`[abandoned-vehicle] navigating to ${formUrl}`);
    await page.goto(formUrl, { waitUntil: 'domcontentloaded' });

    await page.locator('#plate').fill(fields.plate);
    await page.locator('#plateState').selectOption(fields.plateState);
    await page.locator('#vehicle').fill(fields.vehicle);
    await page.locator('#location').fill(fields.location);
    await page.locator('#daysObserved').fill(String(fields.daysObserved));
    if (fields.notes) {
      await page.locator('#notes').fill(fields.notes);
    }

    await page.locator('#submit-btn').click();
    await page.locator('#case-id').waitFor({ state: 'visible', timeout: 5000 });

    const caseId = (await page.locator('#case-id').textContent())?.trim();
    if (!caseId) throw new Error('Submission succeeded but no case ID was returned.');

    const elapsedMs = Date.now() - started;
    logger.log(`[abandoned-vehicle] received case ${caseId} in ${elapsedMs}ms`);
    return { caseId, elapsedMs };
  } finally {
    await context.close();
    await browser.close();
  }
}
