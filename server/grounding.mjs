const words = value => value.normalize("NFKC").toLowerCase().replace(/’/g, "'").match(/[$€£%]|[\p{L}\p{N}]+(?:['.-][\p{L}\p{N}]+)*/gu) || [];
const sameWords = (a, b) => JSON.stringify(words(a)) === JSON.stringify(words(b));
const sentenceCase = text => text.replace(/^\p{Ll}/u, letter => letter.toUpperCase());

// Only remove an announcement wrapper when the remaining text can stand on its own.
const preamble = /^(?:(?:we(?:'re|’re| are)|i(?:'m|’m| am)) (?:excited|pleased|happy|thrilled) to (?:announce|say|share|tell you) that|(?:i|we) (?:just )?(?:want|wanted) to (?:say|share|tell you) that|(?:here(?:'s|’s| is) the thing|to be (?:completely )?honest|as you (?:already )?know)[,:])\s+/i;
const vagueWords = new Set(words("introducing we are we're our the a an of for with is build building built platform product technology solution solutions tool tools future new next generation world world-class best groundbreaking game-changing revolutionary revolutionizing cutting-edge seamless seamlessly innovative innovation amazing powerful empowering empower empowers leveraging leverage transform transforms transforming transformed unlock unlocks unlimited potential work working business businesses team teams collaboration productivity experience experiences your you better smarter faster ever excellence ecosystem modern redefine redefining"));
const fillers = /^(?:basically|essentially|quite frankly),\s+/i;

// These frames describe the act of speaking. Only drop one when the following words form a clause.
export function announcementCut(line) {
  const frame = line.match(/^(?:(?:we(?:['’]re| are)|i(?:['’]m| am)) (?:excited|pleased|happy|thrilled|delighted|proud) to (?:announce|say|share|tell you)|(?:we|i) (?:just )?(?:want|wanted) to (?:say|share|tell you)) (?:that )?(.+)$/is);
  if (!frame) return null;
  const rest = frame[1];
  // An announcer's "a new product", "next Friday" or "the board" is an object, not an opening.
  if (!/^(?:(?:i|we|you|they|he|she|it)\s+(?:[a-z]{2,}|['’])|(?:i|we|you|they|he|she|it)['’](?:m|re|ve|ll|d|s)\b|[^.!?]{2,75}\s+(?:is|are|was|were|has|have|had|will|can|could|spent|lost|found|built|sold|cost|failed|stopped|started|paid|bought|sent|dropped|rose|fell|saved)\b)/i.test(rest)) return null;
  if (/^(?:for|with|because|while|when|by|if)\b/i.test(rest) || /^[^.!?]{1,75}\b(?:that|which|who|whose|where)\b/i.test(rest.split(/\b(?:is|are|was|were|has|have|had|will|can|could)\b/i)[0])) return null;
  return { removed: line.slice(0, line.length - rest.length).trim(), line: sentenceCase(rest) };
}

const promotionalLanguage = /\b(?:(?:excited|pleased|thrilled|happy|proud|delighted) to (?:announce|share|introduce|unveil|launch|bring|be)\b|(?:revolutioni[sz]|transform|redefin|reimagin|empower|unlock)(?:e|es|ing|izing|ising)?\b|(?:changing|change|changes) the (?:game|future|way)\b|game[- ]changing|next[- ]generation|innovative (?:platform|solution|technology)|future of|the power of|unleash(?:ing)? the potential)\b/i;
export function promotionalDiagnosis(line, grades) {
  const marker = line.match(promotionalLanguage);
  if (!marker || grades[2].score > 2 || grades[3].score > 3 || /\?|\d/.test(line)) return null;
  return { problem: "empty announcement", quote: marker[0], why: "“" + marker[0] + "” tells us how to feel before we know what anyone can do.", useProductAction: true };
}

export const nextBeats = {
  cause: "Use the next beat to show what led to it.",
  consequence: "Show us what changed right after that moment.",
  proof: "Let the next shot give us one detail we can check.",
  demonstration: "Show the action in the next shot so we can see what you mean.",
  meaning: "Use the next shot to put a face or an object to those words.",
  answer: "Spend the next beat answering the question you just opened.",
};
export const slotLabels = {
  action: "what someone can actually do",
  person: "who this is for",
  evidence: "one detail you can show on camera",
  cost: "what it costs the person in the scene",
};

function safeCuts(hook) {
  const withoutOpening = sentenceCase(hook.replace(preamble, ""));
  const withoutFillers = text => sentenceCase(text.replace(fillers, "").replace(/ {2,}/g, " ").trim());
  return [...new Set([withoutOpening, withoutFillers(hook), withoutFillers(withoutOpening)])]
    .filter(line => line && !sameWords(line, hook));
}

export function groundedEdit(hook, review) {
  const cuts = safeCuts(hook);
  const next = review.nextBeat === "answer" && !hook.includes("?") ? nextBeats.cause : nextBeats[review.nextBeat] || nextBeats.proof;
  const cut = cuts.find(line => sameWords(line, review.revision || "")) || cuts.at(-1);
  if (cut) {
    // Publish the source-derived text. Model punctuation cannot flip "did" into "did?".
    return { kind: "cut", revision: cut, advice: "Cut the windup and let the new first words do the work." };
  }
  const broad = words(hook).every(word => vagueWords.has(word));
  if (broad) {
    return {
      kind: "slot",
      revision: "[Who it’s for] can [do the specific thing you can show].",
      advice: "Fill in the person and the action. Say those two things out loud as the opening.",
    };
  }
  if (review.editChoice === "fill" && review.specificity.score <= 2) {
    const slot = slotLabels[review.missingDetail] || slotLabels.evidence;
    const base = /[.!?…]$/.test(hook) ? hook : hook + ".";
    return { kind: "slot", revision: base + " [" + slot + "]", advice: "Keep your original detail. Fill the bracket with something you can actually show." };
  }
  return { kind: "keep", revision: hook, advice: "Keep that line. " + next };
}
