import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { stopStrays } from './apps.js';
import { runDir } from './findings.js';
import { summarise } from './reporter.js';
/**
 * Playwright global teardown: stop any app a killed test left running, and write the report if the eye's
 * reporter did not (another --reporter replaced it). The reporter's own report, with failures and skips, wins.
 */
export default async function teardown() {
    stopStrays();
    if (!existsSync(join(runDir(), 'findings.json')) && existsSync(join(runDir(), 'findings.jsonl')))
        await summarise();
}
