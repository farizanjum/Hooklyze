import { test } from "node:test";
import assert from "node:assert/strict";
import { hookIssue, parseWebsite } from "./input-validation.mjs";

test("short spoken hooks remain eligible while obvious keyboard input is stopped", () => {
  for (const text of ["Watch this.", "Free forever", "Why now?", "Knock knock.", "GPT wins", "99 problems", "Stop! 等一下"]) {
    assert.equal(hookIssue(text), "", text);
  }
  for (const text of ["", "cdvbvfv", "!", "123 456", "asdf qwerty", "asdasd fghfgh", "aaaa bbbb", "cdvbvfv 12 34", "x ".repeat(251)]) {
    assert.ok(hookIssue(text), text);
  }
});

test("preview and submission use the same public website address rules", () => {
  for (const url of ["fariz.tech", "www.fariz.tech", "https://FARIZ.tech/product?q=demo", "http://site.com/"]) {
    assert.ok(parseWebsite(url), url);
  }
  for (const url of ["cdvbvfv", "https:/fariz.tech", "//fariz.tech", "fariz..tech", "fariz .tech", "ftp://fariz.tech", "example.com:8080", "http://127.0.0.1", "https://u:p@site.com", "foo.local"]) {
    assert.equal(parseWebsite(url), null, url);
  }
});
