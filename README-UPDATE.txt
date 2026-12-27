PaisaWapas consolidated update

Files in this package:
- rules.js          Shared RBI rule engine, parser, calculation, next steps and letter
- api/agent.js      Gemini function-calling API with deterministic validation
- test.js           Regression tests (run with npm test)
- index.html        Updated result display and RBI source link

Important RBI accuracy notes:
- ATM cash-not-dispensed: T+5, ₹100 per day beyond T+5 to account holder.
- UPI person-to-person / IMPS / card-to-card credit-push: T+1. The RBI framework says compensation is payable to the beneficiary when the beneficiary account is not credited; it is not automatically the sender's compensation.
- UPI merchant payment and card-present PoS: T+5.
- Online card-not-present disputes are deliberately not calculated by this version because the cited RBI table does not provide a complete TAT/compensation row for them.
- Dates use calendar days. Compensation is indicative and depends on a genuine failed transaction not attributable to the customer, domestic transaction coverage, and the actual reversal/credit status.
- RBI CMS is an escalation route after first complaining to the regulated entity and receiving an unsatisfactory response or no response within 30 days. 14448 is an assistance helpline, not a complaint-filing channel.

After replacing files, run: npm test
Then deploy the main branch on Vercel. Never commit API keys or secrets.
