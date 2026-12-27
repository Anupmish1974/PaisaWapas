// RBI Digital Payments – Customer Protection Directions, 2026 (24 Dec 2026).
// TAT is counted in calendar days. Compensation is payable to the party
// identified by the RBI framework; it is not always the person who sent money.
export const RULES = Object.freeze({
  upi_p2p: {
    label: 'UPI fund transfer (beneficiary account not credited)',
    days: 1,
    compensationPayee: 'beneficiary',
    responsibleParty: 'beneficiary bank',
  },
  upi_merchant: {
    label: 'UPI merchant payment (merchant confirmation not received)',
    days: 5,
    compensationPayee: 'originator',
    responsibleParty: 'payment system participants',
  },
  imps: {
    label: 'IMPS transfer (beneficiary account not credited)',
    days: 1,
    compensationPayee: 'beneficiary',
    responsibleParty: 'beneficiary bank',
  },
  atm: {
    label: 'ATM debit, cash not dispensed',
    days: 5,
    compensationPayee: 'originator',
    responsibleParty: 'issuer / originator bank',
  },
  card_pos: {
    label: 'Card-present PoS payment (merchant confirmation not received)',
    days: 5,
    compensationPayee: 'originator',
    responsibleParty: 'card/payment system participants',
  },
  card_to_card: {
    label: 'Card-to-card transfer (beneficiary card not credited)',
    days: 1,
    compensationPayee: 'beneficiary',
    responsibleParty: 'beneficiary bank',
  },
});

export const SOURCE = 'https://rbi.org.in/scripts/NotificationUser.aspx?Id=13807&Mode=0';
export const CMS = 'https://cms.rbi.org.in';
const DAY = 86_400_000;
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDate(value, field = 'date') {
  if (typeof value !== 'string' || !ISO_RE.test(value)) throw new Error(`Invalid ${field}; use YYYY-MM-DD`);
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw new Error(`Invalid ${field}; check the calendar date`);
  }
  return d;
}
const iso = d => d.toISOString().slice(0, 10);
export const todayIST = () => iso(new Date(Date.now() + 330 * 60_000));

function moneyAmount(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(String(value).replace(/[₹,\s]|rs\.?|inr/gi, ''));
  if (!Number.isFinite(n) || n <= 0 || n > 100_000_000) throw new Error('Enter a valid transaction amount');
  return Math.round(n * 100) / 100;
}

export function checkClaim({ type, txn_date, refund_date = null, amount = null, role = 'originator' }, today = todayIST()) {
  const rule = RULES[type];
  if (!rule) throw new Error('This transaction type is not supported by the current RBI calculator');
  if (!['originator', 'beneficiary'].includes(role)) throw new Error('Unknown customer role');

  const t = parseDate(txn_date, 'transaction date');
  const now = parseDate(today, 'today');
  const end = refund_date ? parseDate(refund_date, 'refund date') : now;
  if (t > now || end < t || end > now) throw new Error('Check the transaction and refund dates');
  const amt = moneyAmount(amount);
  const deadline = new Date(t.getTime() + rule.days * DAY);
  // The TAT deadline itself is allowed. Each calendar day after it counts
  // until the reversal is completed (or today, if still unresolved).
  const delayDays = Math.max(0, Math.round((end.getTime() - deadline.getTime()) / DAY));
  const compensation = delayDays * 100;
  const userIsPayee = role === rule.compensationPayee;

  return {
    type,
    label: rule.label,
    txn_date,
    refund_date,
    amount: amt,
    role,
    tat: `T+${rule.days}`,
    deadline: iso(deadline),
    delay_days: delayDays,
    compensation_inr: compensation,
    compensation_payee: rule.compensationPayee,
    user_is_compensation_payee: userIsPayee,
    user_compensation_inr: userIsPayee ? compensation : 0,
    responsible_party: rule.responsibleParty,
    as_of: refund_date || today,
    status: refund_date ? 'reversed' : delayDays > 0 ? 'overdue' : 'within_tat',
  };
}

export function nextStep(c) {
  const roleNote = c.compensation_inr && !c.user_is_compensation_payee
    ? `The RBI framework identifies the ${c.compensation_payee} as the compensation payee for this transfer. The amount shown is not automatically payable to you as the ${c.role}.`
    : '';
  if (!c.delay_days) {
    const base = c.refund_date
      ? 'The amount has been reversed. Based on the dates entered, no delay compensation is calculated.'
      : `The stated reversal deadline is ${c.deadline}. Raise a complaint with your bank/payment app now and keep the reference number; check again after the deadline.`;
    return [base, roleNote].filter(Boolean).join(' ');
  }
  const base = `The TAT appears to have been exceeded by ${c.delay_days} calendar day(s). Complain to your bank and, for UPI, through the UPI app. Keep the complaint/reference number. Compensation under the RBI table is expected to be credited suo motu where applicable. If the bank rejects the complaint or does not reply within 30 days, you may approach the RBI Complaint Management System at ${CMS} (helpline 14448 provides guidance; it does not itself register the complaint).`;
  return [base, roleNote].filter(Boolean).join(' ');
}

export function draftLetter(c, amount = c.amount) {
  const amt = amount ? `Rs ${amount}` : '[amount]';
  const senderText = c.role === 'beneficiary'
    ? 'I am the intended beneficiary of this failed transaction.'
    : 'I am the remitter / originator of this transaction.';
  const relief = c.compensation_inr
    ? c.user_is_compensation_payee
      ? `Please complete the reversal / resolution and credit the applicable compensation of Rs ${c.user_compensation_inr} at Rs 100 per day, as calculated up to ${c.as_of}.`
      : `Please complete the reversal to my account. The RBI framework identifies the ${c.compensation_payee} as the compensation payee for this transfer; please ensure the applicable compensation is credited to the eligible beneficiary, if the conditions are met.`
    : 'Please complete the reversal within the applicable RBI timeline and confirm the status in writing.';
  return `Subject: Failed ${c.label} dated ${c.txn_date} – reversal and applicable compensation\n\nDear Sir/Madam,\n\n${senderText}\nOn ${c.txn_date}, ${amt} was debited / expected for a transaction that did not complete (${c.label}).\nTransaction ID / UTR: [fill in]\n${c.refund_date ? `The amount was reversed on ${c.refund_date}.` : 'The amount has not yet been reversed / resolved.'}\n\nUnder the Reserve Bank of India (Digital Payments – Customer Protection) Directions, 2026, the applicable TAT is ${c.tat}; the stated deadline was ${c.deadline}. The delay calculated up to ${c.as_of} is ${c.delay_days} calendar day(s).\n\n${relief}\nPlease provide the complaint reference number and written confirmation of the action taken.\n\nRegards,\n[Name]\n[Registered mobile number]`;
}

const MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const dateFromMonth = (day, month, year, today) => {
  let y = year ? Number(year) : Number(today.slice(0, 4));
  const make = () => `${y}-${String(MONTHS.indexOf(month) + 1).padStart(2, '0')}-${String(Number(day)).padStart(2, '0')}`;
  if (!year && make() > today) y--;
  return make();
};

export function parseText(text, today = todayIST()) {
  const s = String(text || '').toLowerCase();
  const has = re => re.test(s);
  const back = n => iso(new Date(parseDate(today).getTime() - n * DAY));
  if (has(/fraud|scam|unauthori[sz]ed|wrong\s*(person|recipient|upi\s*id)|galat\s*(aadmi|account|upi)|mistakenly\s*sent/)) {
    return { unsupported: 'Fraud, unauthorised payments and money sent to a wrong person need a different process; this failed-transaction calculator cannot assess them.' };
  }
  if (has(/card.{0,8}(online|internet|e[- ]?commerce)|(online|internet|e[- ]?commerce).{0,8}card/)) {
    return { unsupported: 'Online card-not-present disputes are not included in this calculator. Contact your card issuer and use its card-dispute process.' };
  }

  let type = null;
  if (has(/\batm\b|cash\s*(not|didn.t)\s*(dispense|come)|cash nahi nikla/)) type = 'atm';
  else if (has(/card\s*[- ]?to\s*[- ]?card/)) type = 'card_to_card';
  else if (has(/\bimps\b/)) type = 'imps';
  else if (has(/upi|gpay|google\s*pay|phonepe|paytm|bhim/)) {
    const merchant = has(/dukaan|dukan|shop|store|merchant|dukandar|dukaandar|petrol|recharge|swiggy|zomato|amazon|flipkart/);
    const person = has(/friend|dost|bhai|behen|mummy|papa|transfer|bhej|send|sent|receiver|beneficiar|account mein aana/);
    type = merchant ? 'upi_merchant' : person ? 'upi_p2p' : null;
  } else if (has(/\bpos\b|swipe|card present|debit card|credit card/)) {
    type = 'card_pos';
  }

  let txn_date = null, m;
  if ((m = s.match(/\b(\d{4}-\d{2}-\d{2})\b/))) txn_date = m[1];
  else if ((m = s.match(/(\d+)\s*(?:din|days?)\s*(?:pehle|pahle|ago|back)/))) txn_date = back(Number(m[1]));
  else if ((m = s.match(new RegExp(`\\b(\\d{1,2})\\s*(${MONTHS.join('|')})[a-z]*(?:\\s*(\\d{4}))?\\b`)))) {
    txn_date = dateFromMonth(m[1], m[2], m[3], today);
  } else if (has(/\bparso\b|day before yesterday/)) txn_date = back(2);
  else if (has(/\bkal\b|yesterday/)) txn_date = back(1);
  else if (has(/\baaj\b|today/)) txn_date = today;

  const amountMatch = s.match(/(?:₹|rs\.?\s*|inr\s*)([\d,]+(?:\.\d{1,2})?)/i)
    || s.match(/([\d,]+(?:\.\d{1,2})?)\s*(?:rs\b|rupaye|rupees|rupay)/i);
  const amount = amountMatch ? amountMatch[1].replace(/,/g, '') : null;

  // The person typing is assumed to be the sender unless the text clearly
  // says the payment was meant to be received by them.
  const beneficiaryExplicit = has(/mujhe.{0,30}(?:paise|paisa|payment|amount|bhej|receive|credit|mil|aana)|mere\s+(?:account|upi)|i\s+(?:was|am)\s+(?:supposed\s+to\s+)?receive|i\s+(?:received|got)|sent\s+to\s+me|bheja\s+tha\s+mujhe/);
  const originatorExplicit = has(/maine\s+(?:upi\s+)?bhej|dost\s+ko|friend\s+ko|i\s+sent|i\s+transferred|bheje\s+the|bheja\s+tha/);
  const role = beneficiaryExplicit ? 'beneficiary' : 'originator';
  const roleExplicit = beneficiaryExplicit || originatorExplicit;
  const refundMentioned = has(/refund|reversed|wapas\s*aa|paise\s*laut/);
  let refund_date = null;
  if (refundMentioned) {
    const isoMatch = s.match(/(?:refund|reversed|wapas|laut)[^\d]{0,30}(\d{4}-\d{2}-\d{2})/);
    if (isoMatch) refund_date = isoMatch[1];
  }
  return { type, txn_date, amount, role, roleExplicit, refund_date };
}

export function offlineAgent(text, today = todayIST()) {
  const p = parseText(text, today);
  const trace = [`read_message → type=${p.type || '?'}, date=${p.txn_date || '?'}, amount=${p.amount || '?'}`];
  if (p.unsupported) return { trace, ask: p.unsupported };
  if (!p.type) return { trace, ask: 'Payment ka method batayein: ATM, UPI (dukaan ko ya kisi vyakti ko), IMPS, card-present PoS ya card-to-card?' };
  if (!p.txn_date) return { trace, ask: 'Paise kis date ko kate? Jaise “15 Dec” ya “12 din pehle”.' };
  try {
    const claim = checkClaim(p, today);
    trace.push(`check_rbi_rule → ${claim.tat}, deadline ${claim.deadline}`,
      `calculate_compensation → ₹${claim.compensation_inr} (${claim.compensation_payee})`,
      'draft_complaint → ready');
    return { trace, claim, next: nextStep(claim), letter: draftLetter(claim, p.amount) };
  } catch (e) {
    return { trace, ask: e.message };
  }
}
