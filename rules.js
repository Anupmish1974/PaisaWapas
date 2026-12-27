// Single source of truth. RBI (Digital Payments - Customer Protection) Directions, 2026 (24 Dec 2026).
export const RULES = {
  upi_p2p:      { label: 'UPI money transfer (receiver did not get it)', days: 1 },
  upi_merchant: { label: 'UPI payment to shop/merchant (no confirmation)', days: 5 },
  imps:         { label: 'IMPS transfer (receiver did not get it)', days: 1 },
  atm:          { label: 'ATM debit, cash not dispensed', days: 5 },
  card_pos:     { label: 'Card payment at shop/online (no confirmation)', days: 5 },
  card_to_card: { label: 'Card-to-card transfer', days: 1 },
};
export const SOURCE = 'https://rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=13807';
const DAY = 864e5;
const parse = s => {
  const d = new Date(s + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(d) || d.toISOString().slice(0, 10) !== s) throw new Error('Invalid date: ' + s);
  return d;
};
const iso = d => d.toISOString().slice(0, 10);
export const todayIST = () => iso(new Date(Date.now() + 5.5 * 36e5));

export function checkClaim({ type, txn_date, refund_date }, today = todayIST()) {
  const rule = RULES[type];
  if (!rule) throw new Error('Unknown transaction type');
  const t = parse(txn_date), end = parse(refund_date || today);
  if (t > parse(today) || end < t || end > parse(today)) throw new Error('Check the dates');
  const deadline = new Date(+t + rule.days * DAY);
  const delay = Math.max(0, Math.round((end - deadline) / DAY));
  return { type, label: rule.label, txn_date, refund_date: refund_date || null, tat: `T+${rule.days}`,
    deadline: iso(deadline), delay_days: delay, compensation_inr: delay * 100 };
}

export function nextStep(c) {
  if (!c.delay_days) return c.refund_date ? 'Refund came within the RBI time limit. No compensation is due.'
    : `Bank still has time until ${c.deadline}. Raise a complaint now to get a reference number, and check again after that date.`;
  return `1) Complain to your bank (and inside the UPI app, if used) and note the reference number. 2) Compensation should be credited automatically; if it is not, send the letter below. 3) No reply in 30 days, or a bad reply: file free at https://cms.rbi.org.in (helpline 14448).`;
}

export function draftLetter(c, amount) {
  return `Subject: Failed transaction of ${c.txn_date} - ${c.refund_date ? 'compensation' : 'reversal and compensation'}

Dear Sir/Madam,

On ${c.txn_date}, ${amount ? 'Rs ' + amount : '[amount]'} was debited from my account for a transaction that failed (${c.label}).
Transaction ID / UTR: [fill in]
${c.refund_date ? `The amount was reversed only on ${c.refund_date}.` : 'The amount has not been reversed yet.'}

Under the RBI (Digital Payments - Customer Protection) Directions, 2026 and the earlier TAT framework, reversal was due by ${c.deadline} (${c.tat}).
${c.delay_days ? `The delay is ${c.delay_days} day(s). Please ${c.refund_date ? '' : 'reverse the amount and '}credit compensation of Rs ${c.compensation_inr} at Rs 100 per day${c.refund_date ? '' : ' (counted up to today, and still increasing)'}.` : 'Please make sure it is reversed within this time limit.'}

Regards,
[Name]
[Registered mobile number]`;
}

// Offline agent: used when the LLM is unavailable or its free quota is over.
const MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
export function parseText(text, today = todayIST()) {
  const s = text.toLowerCase();
  const back = n => iso(new Date(+parse(today) - n * DAY));
  const has = r => r.test(s);
  let type = null;
  if (has(/\batm\b/)) type = 'atm';
  else if (has(/card.{0,4}to.{0,4}card/)) type = 'card_to_card';
  else if (has(/\bimps\b/)) type = 'imps';
  else if (has(/dukaan|dukan|shop|store|merchant|swiggy|zomato|amazon|flipkart|petrol|recharge/)) type = has(/\bcard\b/) ? 'card_pos' : 'upi_merchant';
  else if (has(/\bcard\b|\bpos\b|swipe/)) type = 'card_pos';
  else if (has(/upi|gpay|google pay|phonepe|paytm|bhim/)) type = has(/friend|dost|bhai|behen|mummy|papa|transfer|bheje|bheja|send|sent/) ? 'upi_p2p' : null;

  let txn_date = null, m;
  if ((m = s.match(/\d{4}-\d{2}-\d{2}/))) txn_date = m[0];
  else if ((m = s.match(/(\d+)\s*(din|days?)\s*(pehle|pahle|ago|back)/))) txn_date = back(+m[1]);
  else if ((m = s.match(new RegExp(`(\\d{1,2})\\s*(${MONTHS.join('|')})[a-z]*(?:\\s*(\\d{4}))?`)))) {
    let y = m[3] ? +m[3] : +today.slice(0, 4);
    const make = () => `${y}-${String(MONTHS.indexOf(m[2]) + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (!m[3] && make() > today) y--;
    txn_date = make();
  } else if (has(/\bparso/)) txn_date = back(2);
  else if (has(/\bkal\b|yesterday/)) txn_date = back(1);
  else if (has(/\baaj\b|today/)) txn_date = today;

  const a = s.match(/(?:₹|rs\.?|inr)\s*([\d,]+)/) || s.match(/([\d,]+)\s*(?:rs\b|rupaye|rupees|rupay|₹)/);
  return { type, txn_date, amount: a ? a[1].replace(/,/g, '') : null };
}

export function offlineAgent(text, today = todayIST()) {
  const p = parseText(text, today);
  const trace = [`read_message → type=${p.type || '?'}, date=${p.txn_date || '?'}, amount=${p.amount || '?'}`];
  if (!p.type) return { trace, ask: 'Payment kaisa tha: ATM, UPI (dost ko / dukaan ko), IMPS ya card?' };
  if (!p.txn_date) return { trace, ask: 'Paise kis date ko kate? Jaise "10 Dec" ya "12 din pehle".' };
  let c;
  try { c = checkClaim(p, today); } catch (e) { return { trace, ask: e.message }; }
  trace.push(`check_rbi_rule → ${c.tat}, deadline ${c.deadline}`, `calculate_compensation → ₹${c.compensation_inr}`, 'draft_complaint → ready');
  return { trace, claim: c, next: nextStep(c), letter: draftLetter(c, p.amount) };
}
