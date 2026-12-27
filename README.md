# PaisaWapas 💸
An AI agent that helps people claim compensation for failed payments.

## Problem (overlooked)
When a UPI, ATM, IMPS or card transaction fails, RBI sets a time limit for reversal and ₹100 per day compensation for delay. It should be credited automatically, but most people do not know the rule, so they cannot check whether they got it.

## What the agent does
1. Reads a Hindi / Hinglish / English message (Gemini function calling).
2. Decides: ask a question, or call `check_claim`.
3. Applies the RBI rule in code, so the LLM never does the maths.
4. Corrects itself if a tool returns an error.
5. Drafts the complaint, gives the escalation path and a follow-up reminder.

`message → Gemini (tool choice) → rules.js → letter + next step + reminder`

## Reliability
If there is no key, the quota is over or the API is down, a rule-based backup runs in the browser. Max 3 LLM calls per request.

## Run / deploy
- Test: `npm test`
- Vercel: import this repo, set `GEMINI_API_KEY` (from Google AI Studio), deploy. Optional: `GEMINI_MODEL`.

## Limits
Failed transactions only (not fraud or wrong-recipient transfers). Days are calendar days. No bank integration: the user files the complaint. Gemini receives the typed message, so do not enter account, card or OTP details.

Source: [RBI (Digital Payments - Customer Protection) Directions, 2026](https://rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=13807)
Source: [RBI Directions](https://rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=13807)

## Live Project
[Open PaisaWapas](https://paisawapas-snowy.vercel.app/)

## Project Demo Video
[Watch the PaisaWapas Demo](https://youtube.com/shorts/d-BCnPadqCI)
