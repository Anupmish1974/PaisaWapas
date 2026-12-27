import { RULES, checkClaim, nextStep, draftLetter, todayIST } from '../rules.js';

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const str = d => ({ type: 'STRING', description: d });
const TOOLS = [{ functionDeclarations: [
  { name: 'check_claim', description: 'Apply the RBI rule: deadline, delay and compensation. Never calculate these yourself.',
    parameters: { type: 'OBJECT', properties: {
      type: { type: 'STRING', enum: Object.keys(RULES), description: Object.entries(RULES).map(([k, v]) => `${k}=${v.label}`).join('; ') },
      txn_date: str('YYYY-MM-DD'), refund_date: str('YYYY-MM-DD, only if money already came back'), amount: str('rupees, digits only') },
      required: ['type', 'txn_date'] } },
  { name: 'ask_user', description: 'Ask ONE question when payment type or date is missing or unclear. Never guess.',
    parameters: { type: 'OBJECT', properties: { question: str('in the user\'s language') }, required: ['question'] } },
] }];

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const text = String(req.body?.text || '').slice(0, 600);
  const key = process.env.GEMINI_API_KEY;
  if (!key || !text) return res.status(503).json({ error: 'LLM unavailable' });
  const today = todayIST();
  const contents = [{ role: 'user', parts: [{ text }] }];
  const trace = [];
  try {
    for (let step = 0; step < 3; step++) {   // hard cap protects the free quota
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: `You help people in India recover money from failed payments. Today is ${today}. The user may write Hindi, Hinglish or English. Use the tools. A wrong-person transfer, fraud or a successful payment is NOT a failed transaction: use ask_user to say this tool cannot handle it.` }] },
          contents, tools: TOOLS, toolConfig: { functionCallingConfig: { mode: 'ANY' } },
        }),
      });
      if (!r.ok) throw new Error('Gemini ' + r.status);
      const content = (await r.json()).candidates?.[0]?.content;
      const call = content?.parts?.find(p => p.functionCall)?.functionCall;
      if (!call) throw new Error('No tool call');
      const args = call.args || {};
      trace.push(`${call.name}(${JSON.stringify(args)})`);
      if (call.name === 'ask_user') return res.json({ trace, ask: String(args.question) });
      let result;
      try {
        const claim = checkClaim(args, today);
        const amount = String(args.amount || '').replace(/\D/g, '');
        trace.push(`result → deadline ${claim.deadline}, ₹${claim.compensation_inr}`, 'draft_complaint → ready');
        return res.json({ trace, claim, next: nextStep(claim), letter: draftLetter(claim, amount) });
      } catch (e) { result = { error: e.message }; }  // agent sees the error and corrects itself
      trace.push('error → ' + result.error);
      contents.push(content, { role: 'user', parts: [{ functionResponse: { name: call.name, id: call.id, response: result } }] });
    }
    throw new Error('Step limit');
  } catch (e) {
    console.error(e.message);
    return res.status(503).json({ error: 'LLM unavailable' });
  }
}
