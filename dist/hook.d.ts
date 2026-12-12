import type { Page } from '@playwright/test';
/** Ask the app (registered through watchingeye/app) to reset its own state. False when it has no reset. */
export declare function appReset(page: Page): Promise<boolean>;
/** What the app says it holds (registered through watchingeye/app), or undefined. */
export declare function appState(page: Page): Promise<unknown>;
