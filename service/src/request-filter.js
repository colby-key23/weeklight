// Decides whether a message is actually asking Colby to do something.
// Shared by Gmail and Slack. Kept deliberately strict: a missed request can be added by hand,
// but a noisy inbox gets ignored.

const VERBS =
  'send|review|confirm|approve|let me know|add|update|schedule|get|make|call|email|text|check|share|look|prepare|reply|respond|sign|submit|fill|bring|help|lead|play|sing|cover|plan|pick|choose|book|order|print|set up|finish|edit|fix|create|find|reach out|follow up|join|attend|meet|come|grab|post|upload|record|write|draft|put together|work on|take care of|handle|organize';

const ASKS = [
  /\b(can|could|would|will) you\b/i,
  /\bwould you (be able|mind|like to)\b/i,
  /\b(are|r) you (available|able|free|good to|okay to|ok to|willing)\b/i,
  /\bdo you (mind|have time|have a (minute|moment|sec)|think you could)\b/i,
  /\b(i|we) (need|want|would like|'d like) (you|your)\b/i,
  /\bneed you to\b/i,
  /\bneed (your|a) (help|answer|input|approval|feedback|decision|ok|okay|thoughts|eyes)\b/i,
  new RegExp(`\\b(please|pls|plz|kindly)\\s+(${VERBS})\\b`, 'i'),
  new RegExp(`\\b(${VERBS})\\b[^.?!\\n]{0,60}\\b(please|pls|plz)\\b`, 'i'),
  /\b(when|what time|which day|how soon) (can|could|will|would) you\b/i,
  /\b(can|could) (we|i get|i have)\b[^.?!\n]{0,80}\?/i,
  /\b(deadline|due (by|on|date)|rsvp by|reply by|respond by|need(ed)? (it|this|them) by)\b/i,
  /\b(by|before) (end of (day|week)|eod|eow|tomorrow|tonight|(mon|tues|wednes|thurs|fri|satur|sun)day)\b[^.\n]{0,40}\?/i,
  /\blet me know (if|when|what|whether|by|how)\b/i,
  /\b(remind(er)? (you|to)|don'?t forget to)\b/i,
];

const NOT_ASKS = [
  /\b(fyi|for your information|no action (is )?(needed|required)|just (a|an) (heads[- ]up|fyi|update|reminder that)|nothing (you need|needed) to do)\b/i,
  /^\s*(thanks|thank you|thx|ty|sounds good|got it|ok(ay)?|great|awesome|perfect|will do|done|👍)[!. ]*$/i,
];

const PROMO = [
  /\bunsubscribe\b/i,
  /\bview (this (email|message) )?in (your |a )?browser\b/i,
  /\b(manage|update) (your )?(email )?preferences\b/i,
  /\b(webinar|livestream|masterclass|summit|virtual event|register now|save your (seat|spot)|reserve your (seat|spot)|early[- ]bird)\b/i,
  /\b(free trial|limited[- ]time|special offer|exclusive offer|% off|percent off|promo code|coupon|discount|flash sale|black friday|cyber monday|upgrade (now|today)|act now|don'?t miss)\b/i,
  /\b(sponsored|advertisement|you('| a)re receiving this (email|message) because)\b/i,
  /\b(newsletter|digest|weekly roundup|product update|release notes)\b/i,
];

export function isPromotional(text) {
  const hits = PROMO.filter((p) => p.test(text)).length;
  return hits >= 1;
}

/** True when the text asks the reader to do, decide, answer or attend something. */
export function looksLikeRequest(text) {
  const value = String(text || '');
  if (!value.trim()) return false;
  if (NOT_ASKS.some((p) => p.test(value)) && !ASKS.slice(0, 7).some((p) => p.test(value))) return false;
  if (ASKS.some((p) => p.test(value))) return true;
  // A direct question aimed at "you".
  return value
    .split(/(?<=[.?!])\s+|\n+/)
    .some((sentence) => /\?\s*$/.test(sentence) && /\byou(r)?\b/i.test(sentence) && sentence.length < 300);
}
