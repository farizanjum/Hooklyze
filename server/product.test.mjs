import test from "node:test";
import assert from "node:assert/strict";
import { productFacts, hasSupportedQuantities, fallbackOpening, selfContained } from "./product.mjs";
import { publicSiteURL, isPublicIPv4, extractSite, reviewEvidence } from "./site.mjs";

test("reads public web addresses and rejects credentials, non-web schemes and private address space", () => {
  assert.equal(publicSiteURL("www.example.com/features#start").href, "https://www.example.com/features");
  for (const url of ["http://localhost/", "http://127.0.0.1", "http://[::1]/", "file:///a", "https://me:pass@example.com", "https://site.com:444/"]) assert.throws(() => publicSiteURL(url));
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.12", "192.168.1.1", "169.254.169.254", "100.64.0.5", "198.19.0.1", "192.0.2.1", "203.0.113.5", "::1"]) assert.equal(isPublicIPv4(ip), false);
  assert.equal(isPublicIPv4("93.184.216.34"), true);
});

test("extracts article text and description, excluding scripts and navigation", () => {
  const page = extractSite('<html><head><title>Night Notes</title><meta name="description" content="A shared task list for night-shift nurses."></head><body><nav><p>Ignore this navigation block.</p></nav><p>Nurses can <strong>attach voice notes</strong> to unfinished tasks.</p><script>send a million emails for free</script></body></html>', "https://example.com/");
  assert.equal(page.title, "Night Notes");
  assert.ok(page.evidence.includes("Nurses can attach voice notes to unfinished tasks."));
  assert.ok(page.evidence.every(text => !text.includes("navigation") && !text.includes("million")));
  assert.throws(() => extractSite("<title>Security Checkpoint</title><p>Please wait for verification.</p>", "https://example.com"));
});

test("reads revealed feature cards and selects concrete evidence for the submitted hook", () => {
  const page = extractSite(`
    <meta name="description" content="A set of writing tools for small teams.">
    <p>Build workflows across every department.</p>
    <div hidden id="S:1"><h4>Plain English</h4><p>Write marketing emails without stock phrases.</p></div>
    <div hidden><h4>Discard</h4><p>A hidden marketing announcement for internal use.</p></div>
    <script>$RC("B:1","S:1")</script>`, "https://example.com/");
  const evidence = reviewEvidence(page, "Your AI agent is dumb at marketing");
  assert.equal(evidence[0], page.description);
  assert.ok(evidence[1].includes("Write marketing emails"));
  assert.ok(evidence.every(line => !line.includes("internal use")));
  assert.equal(evidence.filter(line => line.includes("stock phrases")).length, 1);
});

test("keeps source evidence attached and refuses an unsupported number", () => {
  const fact = "ShiftNote lets night-shift nurses hand off unfinished tasks to the morning team.";
  const facts = productFacts({ description: fact, evidence: [fact, "The tool can also…"] });
  assert.deepEqual(facts, [fact]);
  assert.equal(hasSupportedQuantities("Handoff in 30 seconds.", facts), false);
  assert.deepEqual(fallbackOpening(facts), { line: "How can night-shift nurses hand off unfinished tasks to the morning team?", support: [fact], exact: true });
  const limited = "Acme only helps teams find duplicate charges when they import a statement.";
  assert.equal(fallbackOpening([limited]).line, limited);
});

test("a privacy feature list never becomes the finished spoken opening", () => {
  const list = "No cookies, no persistent identifiers, no cross-site or cross-device tracking.";
  const fact = "Plausible is privacy-friendly web analytics that doesn't collect personal data or track individual users.";
  for (const fragment of [list, "Easy to use and privacy-friendly Google Analytics alternative", "Without keeping personal data.", "See pricing"]) assert.equal(selfContained(fragment), false);
  assert.throws(() => fallbackOpening([list, "See pricing"]));
  const result = fallbackOpening([list, fact], [list]);
  assert.deepEqual(result.support, [fact]);
  assert.equal(result.line, "What if your web analytics didn’t collect personal data or track individual users?");
  assert.ok(selfContained(result.line));
});
