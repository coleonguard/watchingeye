import { randomBytes } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { flag } from './config.js';
import { out, runDir } from './findings.js';
/**
 * Playwright global setup: start every run from an empty run folder, whatever reporters are in use
 * (WATCHINGEYE_KEEP=1 keeps it), and give the run an id that the report and findings.json carry.
 */
export default async function setup() {
    if (!flag('WATCHINGEYE_KEEP'))
        rmSync(runDir(), { recursive: true, force: true });
    mkdirSync(runDir(), { recursive: true });
    // Thousands of screenshots and replays: keep them out of git and out of the Spotlight index (which can eat a Mac).
    writeFileSync(join(out(), '.metadata_never_index'), '');
    writeFileSync(join(out(), '.gitignore'), '*\n');
    const id = `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}-${randomBytes(3).toString('hex')}`;
    process.env.WATCHINGEYE_RUN = id;
    writeFileSync(join(runDir(), 'run.json'), JSON.stringify({ id, started: Date.now() }, null, 2));
}
