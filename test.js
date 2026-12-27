import assert from 'node:assert/strict';
import { checkClaim, offlineAgent, parseText, todayIST } from './rules.js';
import handler from './api/agent.js';

const T = '2026-12-27';

// RBI TAT / calendar-day calculations.
assert.equal(checkClaim({ type: 'atm', txn_date: '2026-12-15' }, T).deadline, '2026-12-20');
assert.equal(checkClaim({ type: 'atm', txn_date: '2026-12-15' }, T).compensation_inr, 700);
assert.equal(checkClaim({ type: 'upi_merchant', txn_date: '2026-12-18' }, T).compensation_inr, 400);
assert.equal(checkClaim({ type: 'upi_p2p', txn_date: '2026-12-26' }, T).compensation_inr, 0);
assert.equal(checkClaim({ type: 'upi_p2p', txn_date: '2026-12-23' }, T).compensation_inr, 300);
assert.equal(checkClaim({ type: 'imps', txn_date: '2026-12-23' }, T).compensation_inr, 300);
assert.equal(checkClaim({ type: 'card_to_card', txn_date: '2026-12-23' }, T).compensation_inr, 300);

// Compensation payee: credit-push transfer compensation belongs to beneficiary.
const senderClaim = checkClaim({ type: 'upi_p2p', txn_date: '2026-12-23', role: 'originator' }, T);
assert.equal(senderClaim.compensation_payee, 'beneficiary');
assert.equal(senderClaim.user_compensation_inr, 0);
const receiverClaim = checkClaim({ type: 'upi_p2p', txn_date: '2026-12-23', role: 'beneficiary' }, T);
assert.equal(receiverClaim.user_compensation_inr, 300);

// Refund stops the clock on the reversal date.
assert.equal(checkClaim({ type: 'atm', txn_date: '2026-12-01', refund_date: '2026-12-08' }, T).compensation_inr, 200);
assert.equal(checkClaim({ type: 'atm', txn_date: '2026-12-01', refund_date: '2026-12-06' }, T).compensation_inr, 0);

// Invalid input is rejected.
assert.throws(() => checkClaim({ type: 'atm', txn_date: '2026-02-31' }, T));
assert.throws(() => checkClaim({ type: 'atm', txn_date: '2026-12-28' }, T));
assert.throws(() => checkClaim({ type: 'atm', txn_date: '2026-12-01', refund_date: '2026-12-28' }, T));
assert.throws(() => checkClaim({ type: 'atm', txn_date: '2026-12-01', amount: '-500' }, T));

// Hindi / Hinglish parsing.
assert.equal(offlineAgent('ATM se 2000 rupaye kat gaye, 12 din pehle', T).claim.compensation_inr, 700);
assert.equal(offlineAgent('Dukaan pe UPI se 450 rs kate 9 din pehle', T).claim.compensation_inr, 400);
assert.equal(offlineAgent('Dost ko UPI se ₹1500 bheje the kal, use nahi mile', T).claim.type, 'upi_p2p');
assert.equal(offlineAgent('Dost ko UPI se ₹1500 bheje the kal, use nahi mile', T).claim.user_compensation_inr, 0);
assert.equal(parseText('Mujhe UPI se paise bheje gaye, kal credit nahi hue', T).role, 'beneficiary');
assert.equal(parseText('Dost ne mujhe UPI se ₹500 bheje, kal credit nahi hue', T).role, 'beneficiary');
assert.equal(parseText('Dost ko UPI se ₹500 bheje, kal nahi mile', T).role, 'originator');
assert.ok(offlineAgent('paise kat gaye', T).ask);
assert.ok(offlineAgent('UPI se galat aadmi ko paise bhej diye', T).ask);
assert.ok(offlineAgent('online card payment failed yesterday', T).ask);

// API validates tool output against clear deterministic facts from the user's message.
process.env.GEMINI_API_KEY = 'test-key';
const replies = [{ type: 'atm', txn_date: 'bad' }, { type: 'atm', txn_date: '2026-12-15' }];
globalThis.fetch = async () => ({
  ok: true,
  json: async () => ({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'check_claim', id: 'call-1', args: replies.shift() } }] } }] }),
});
let body;
const res = { status() { return this; }, json(value) { body = value; return this; } };
await handler({ method: 'POST', body: { text: 'ATM se 2000 rupaye kat gaye, 12 din pehle' } }, res);
assert.ok(body.claim);
assert.equal(body.claim.txn_date, '2026-12-15');
assert.equal(body.claim.compensation_inr, 700);
assert.ok(body.trace.some(item => item.startsWith('verified_claim')));

console.log('All PaisaWapas tests passed');
