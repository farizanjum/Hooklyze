const words = new Intl.Segmenter(undefined, { granularity: "word" });
const keyboardRows = ["qwertyuiop", "asdfghjkl", "zxcvbnm", "poiuytrewq", "lkjhgfdsa", "mnbvcxz"];

function looksMashed(word) {
  const lower = word.toLowerCase();
  const repeated = /^([a-z]{3,4})\1+$/.exec(lower);
  return /^(.)\1{3,}$/u.test(lower) ||
    (repeated && keyboardRows.some(row => row.includes(repeated[1]))) ||
    (lower.length >= 4 && keyboardRows.some(row => row.includes(lower))) ||
    (/^[a-z]{5,}$/i.test(word) && word !== word.toUpperCase() && !/[aeiouy]/i.test(word));
}

export function hookIssue(line) {
  if (line.length > 500) return "Keep your opening to 500 characters.";
  const tokens = Array.from(words.segment(line), part => part.isWordLike ? part.segment : "").filter(Boolean);
  if (tokens.length < 2) return "Write at least two words from your opening line.";
  const plausible = tokens.filter(word => !looksMashed(word));
  if (plausible.length < 2 || !plausible.some(word => /\p{L}/u.test(word)) ||
      (tokens.length > 2 && tokens.every(word => /^[a-z]$/i.test(word)))) {
    return "Write the words you’d actually say in your opening.";
  }
  return "";
}

export const websiteHint = "Enter a public website address, like fariz.tech or https://fariz.tech.";

export function parseWebsite(input) {
  if (typeof input !== "string" || input.length > 2048) return null;
  const value = input.trim();
  if (!value || /[\s\\]/u.test(value)) return null;
  const explicit = /^[a-z][a-z\d+.-]*:/i.test(value);
  if (explicit && !/^https?:\/\/[^/]/i.test(value)) return null;
  if (!explicit && /^[/?#]/.test(value)) return null;
  let url;
  try { url = new URL(explicit ? value : "https://" + value); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const domain = /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+(?:[a-z]{2,63}|xn--[a-z\d-]{2,59})$/;
  if (url.username || url.password || url.port || !domain.test(host) || host.length > 253 ||
      /(?:^|\.)(?:localhost|local|lan|home|internal|test|invalid|example|onion)$/.test(host)) return null;
  url.hostname = host;
  url.hash = "";
  return url;
}
