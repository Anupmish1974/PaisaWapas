import { RULES, checkClaim, nextStep, draftLetter, todayIST, parseText } from '../rules.js';

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const str = description => ({ type: 'STRING', description });
const TOOLS = [{ functionDeclarations: [
  {
    name: 'check_claim',
    description: 'Use this tool to apply the RBI TAT. Never calculate dates or compensation yourself. Choose only a clearly identified transaction type and date.',
    parameters: { type: 'OBJECT', properties: {
      type: { type: 'STRING', enum: Object.keys(RULES), description: Object.entries(RULES).map(([k, v]) => `${k}: ${v.label}`).join('; ') },
      txn_date: str('Transaction date in YYYY-MM-DD'),
      amount: str('Transaction amount in rupees, digits only, if stated'),
      role: { type: 'STRING', enum: ['originator', 'beneficiary'], description: 'Whether the user sent the payment or was the intended recipient' },
    }, required: ['type', 'txn_date'] },
  },
  {
    name: 'ask_user',
    description: 'Ask exactly one concise question if the payment rail, transaction subtype, date or sender/receiver role is unclear.',
    parameters: { type: 'OBJECT', properties: { question: str('One question in the user’s language') }, required: ['question'] },
  },
] }];

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const text = String(req.body?.text || '').trim().slice(0, 600);
  if (!text) return res.status(400).json({ error: 'Please describe the failed transaction' });

  const today = todayIST();
  const parsed = parseText(text, today);
  if (parsed.unsupported) return res.status(200).json({ trace: ['safety_check → unsupported transaction'], ask: parsed.unsupported });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: 'LLM unavailable' });

  const contents = [{ role: 'user', parts: [{ text }] }];
  const trace = [];
  try {
    for (let step = 0; step < 3; step++) {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: `You classify failed domestic payment transactions in India. Today is ${today}. User language may be Hindi, Hinglish or English. A failed transaction must not be attributable to the customer. Do not handle fraud, unauthorised payments or wrong-recipient transfers. Distinguish UPI transfer to a person from UPI merchant payment. Distinguish sender (originator) from intended receiver (beneficiary). Use exactly one tool. Never invent a date, amount, refund or role.` }] },
          contents,
          tools: TOOLS,
          toolConfig: { functionCallingConfig: { mode: 'ANY' } },
        }),
      });
      if (!response.ok) throw new Error(`Gemini ${response.status}`);
      const content = (await response.json()).candidates?.[0]?.content;
      const call = content?.parts?.find(part => part.functionCall)?.functionCall;
      if (!call) throw new Error('No tool call');
      const args = call.args || {};
      trace.push(`${call.name}(${JSON.stringify(args)})`);

      if (call.name === 'ask_user') {
        return res.status(200).json({ trace, ask: String(args.question || 'Please clarify the payment type and date.') });
      }
      if (call.name !== 'check_claim') throw new Error('Unexpected tool');

      // Deterministic text extraction wins whenever it found a clear value.
      // Gemini may fill a missing field, but cannot override a clear user fact.
      const type = parsed.type || args.type;
      const txn_date = parsed.txn_date || args.txn_date;
      const amount = parsed.amount || args.amount || null;
      const role = parsed.roleExplicit ? parsed.role : (args.role || parsed.role || 'originator');
      const verifiedArgs = { type, txn_date, amount, role, refund_date: parsed.refund_date || null };
      try {
        const claim = checkClaim(verifiedArgs, today);
        trace.push(`verified_claim → ${claim.tat}, deadline ${claim.deadline}, compensation ₹${claim.compensation_inr} (${claim.compensation_payee})`);
        return res.status(200).json({ trace, claim, next: nextStep(claim), letter: draftLetter(claim, amount) });
      } catch (error) {
        const result = { error: error.message };
        trace.push(`validation_error → ${result.error}`);
        contents.push(content, { role: 'user', parts: [{ functionResponse: { name: call.name, id: call.id, response: result } }] });
      }
    }
    throw new Error('Tool step limit reached');
  } catch (error) {
    console.error(error.message);
    return res.status(503).json({ error: 'LLM unavailable' });
  }
}
