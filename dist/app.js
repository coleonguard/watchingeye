export function eye(app) {
    const w = globalThis;
    w.__watchingeye?.register?.(app);
}
