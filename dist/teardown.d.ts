/**
 * Playwright global teardown: stop any app a killed test left running, and write the report if the eye's
 * reporter did not (another --reporter replaced it). The reporter's own report, with failures and skips, wins.
 */
export default function teardown(): Promise<void>;
