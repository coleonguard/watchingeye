import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { defineEye, DEFAULT_WORDS, type App } from 'watchingeye';

const server = fileURLToPath(new URL('./site/server.mjs', import.meta.url));
/** Every order the app takes during a sweep: the monkey must place none. */
export const ordersLog = fileURLToPath(new URL('./.watchingeye/run/orders.log', import.meta.url));
/** Every reset watchingeye asked of the server (the optional reset endpoint). */
export const resetsLog = fileURLToPath(new URL('./.watchingeye/run/resets.log', import.meta.url));
const item = (name: string, price: number, qty = 1) => ({ name, price, qty });
const FULL = [item('Ceramic mug', 1200, 2), item('Linen tea towel', 900), item('Pour-over kettle', 4500)];
const ADDRESS = { name: 'Ada Example', street: '1 Test Street', postal: '8001', country: 'Switzerland' };
const CARD = { cardName: 'Ada Example', number: '4242 4242 4242 4242', expiry: '12/30', cvc: '123' };

async function seed(app: App, s: object) {
  await fetch(`${app.url}/api/scenario`, { method: 'POST', body: JSON.stringify(s) });
}

export default defineEye({
  name: 'Checkout wizard',
  async start(port) {
    const p = spawn(process.execPath, [server, '--port', String(port)], { env: { ...process.env, ORDERS_LOG: ordersLog, RESETS_LOG: resetsLog } });
    await new Promise<void>((ok, fail) => { p.stdout.on('data', (d: Buffer) => { if (String(d).includes('listening')) ok(); }); p.on('exit', (c) => fail(new Error(`server exited ${c}`))); });
    return { url: `http://127.0.0.1:${port}`, pid: p.pid, kill: async () => { p.kill(); }, close: async () => { if (p.exitCode === null) p.kill(); } };
  },
  scenarios: [
    { name: 'empty', about: 'Nothing in the cart', setup: async () => ['/cart'] },
    { name: 'full', about: 'Three items, address and card on file', monkey: true,
      setup: async (app) => { await seed(app, { cart: FULL, address: ADDRESS, card: CARD }); return ['/cart?confirm=1', '/address', '/payment', '/review', '/cart']; } },
    { name: 'aria-modal', about: 'The confirm-remove dialog claims aria-modal but blocks nothing',
      setup: async (app) => { await seed(app, { cart: FULL }); return ['/cart?confirm=1&modal=aria']; } },
    { name: 'long-names', about: 'Products with very long names',
      setup: async (app) => { await seed(app, { cart: [item('Hand-thrown stoneware espresso cup with matching saucer, speckled oatmeal glaze, set of four, dishwasher safe', 3600), ...FULL] }); return ['/cart', '/review']; } },
    { name: 'declined', about: 'The server declines the card on file',
      setup: async (app) => { await seed(app, { cart: FULL, address: ADDRESS, card: CARD, declineCard: true }); return ['/payment']; }, expected: [/402/] },
    { name: 'slow', about: 'Every API answer takes 2.5 s',
      setup: async (app) => { await seed(app, { cart: FULL, address: ADDRESS, slowMs: 2500 }); return ['/cart', '/address']; } },
    { name: 'save-fails', about: 'Saving the address fails with a 500',
      setup: async (app) => { await seed(app, { cart: FULL, address: ADDRESS, failAddressSave: true }); return ['/address']; }, expected: [/500/] },
  ],
  theme: { ground: '#FAFAFA', accents: { brand: '#0B57D0', pass: '#1A7F37', fail: '#B42318' } },
  // Replays reuse one server (C): POST /__eye/reset between them, instead of a fresh server per replay.
  reset: '/__eye/reset',
  reuse: true,
  evidence: { pass: '#1A7F37', scopeAttr: 'data-scope', truth: async (app) => (await fetch(`${app.url}/api/truth`)).json() },
  ready: (page) => page.locator('main[data-ready]').waitFor(),
  // The default avoid list matches "pay" in "Continue to payment" and "remove": see FRICTION.md.
  monkey: { avoid: /place order/i, words: [...DEFAULT_WORDS, '🛒🔥', '99999999999999999999', '\u200b'] },
  // Place order is pressed only as a double click, to check it places one order.
  probes: { submit: /place order/i },
});
