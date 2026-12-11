import { stopStrays } from './apps.js';
/** Playwright global teardown: stop any app a killed test left running. */
export default async function teardown() {
    stopStrays();
}
