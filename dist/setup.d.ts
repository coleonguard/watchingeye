/**
 * Playwright global setup: start every run from an empty run folder, whatever reporters are in use
 * (WATCHINGEYE_KEEP=1 keeps it), and give the run an id that the report and findings.json carry.
 */
export default function setup(): Promise<void>;
