/** Ask the app (registered through watchingeye/app) to reset its own state. False when it has no reset. */
export async function appReset(page) {
    return page.evaluate(async () => {
        const a = window.__watchingeye?.app;
        if (!a?.reset)
            return false;
        await a.reset();
        return true;
    }).catch(() => false);
}
/** What the app says it holds (registered through watchingeye/app), or undefined. */
export async function appState(page) {
    return page.evaluate(() => {
        const a = window.__watchingeye?.app;
        try {
            return a?.state ? JSON.parse(JSON.stringify(a.state())) : undefined;
        }
        catch {
            return undefined;
        }
    }).catch(() => undefined);
}
