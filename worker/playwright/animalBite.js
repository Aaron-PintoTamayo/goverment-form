import { chromium } from 'playwright';

export async function submitAnimalBiteReport({ formUrl, fields, logger = console }) {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const started = Date.now();

  try {
    logger.log(`[animal-bite] navigating to ${formUrl}`);
    await page.goto(formUrl, { waitUntil: 'domcontentloaded' });

    await page.locator('#victimName').fill(fields.victimName);
    await page.locator('#victimPhone').fill(fields.victimPhone);
    await page.locator('#biteDate').fill(fields.biteDate);
    await page.locator('#location').fill(fields.location);
    await page.locator('#animalType').selectOption(fields.animalType);
    await page.locator('#ownerKnown').selectOption(fields.ownerKnown);
    if (fields.animalDescription) {
      await page.locator('#animalDescription').fill(fields.animalDescription);
    }
    await page.locator('#biteDescription').fill(fields.biteDescription);
    await page.locator('#medicalSought').selectOption(fields.medicalSought);

    await page.locator('#submit-btn').click();
    await page.locator('#case-id').waitFor({ state: 'visible', timeout: 5000 });

    const caseId = (await page.locator('#case-id').textContent())?.trim();
    if (!caseId) throw new Error('Submission succeeded but no case ID was returned.');

    const elapsedMs = Date.now() - started;
    logger.log(`[animal-bite] received case ${caseId} in ${elapsedMs}ms`);
    return { caseId, elapsedMs };
  } finally {
    await context.close();
    await browser.close();
  }
}
