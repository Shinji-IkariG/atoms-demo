import { expect, type Locator } from '@playwright/test'

// The downloaded page mounts its srcdoc asynchronously. On a fresh mobile
// viewport the DOM can become actionable one paint before Chromium routes
// pointer events to the child. Probe hit-testing without sending an action.
export async function waitForAppSurface(control: Locator) {
  await expect.poll(async () => {
    await control.hover()
    return control.evaluate(element => element.matches(':hover'))
  }).toBe(true)
}
