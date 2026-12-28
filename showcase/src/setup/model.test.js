import assert from "node:assert/strict";
import test from "node:test";
import {
  castVote,
  createDraft,
  describeRules,
  lockRules,
  minutesText,
  PRESETS,
  quorumNeeded,
  tally,
  validateMembers,
  validateQuestion,
} from "./model.js";

const NOW = new Date(2026, 11, 28, 12, 0);
const rulesFor = (preset, changes = {}) => lockRules({ ...createDraft(preset, NOW), ...changes });
const voteAll = (rules, choices) => choices.map((choice, i) => ({ member: rules.members[i], choice }));

test("every setup except custom is ready to use as it comes", () => {
  for (const { id } of PRESETS) {
    const draft = createDraft(id, NOW);
    const errors = { ...validateQuestion(draft, NOW), ...validateMembers(draft) };
    const expected = id === "custom" ? ["title", "options", "members"] : [];
    assert.deepEqual(Object.keys(errors), expected, id);
  }
});

test("a setup only turns on rules it shows a field for", () => {
  for (const preset of PRESETS) {
    const draft = createDraft(preset.id, NOW);
    const on = {
      description: draft.description,
      link: draft.link,
      quorum: draft.quorum !== "none",
      deadline: draft.deadline,
      abstain: draft.abstain,
      minutes: draft.minutes,
    };
    for (const [field, value] of Object.entries(on)) {
      if (value) assert.ok(preset.fields.includes(field), `${preset.id}: ${field}`);
    }
  }
});

test("drafts do not share lists", () => {
  createDraft("board", NOW).members.push("Someone else");
  assert.equal(createDraft("board", NOW).members.length, 5);
});

test("rejects bad questions, choices, links and deadlines", () => {
  const draft = createDraft("custom", NOW);
  const check = (changes) => validateQuestion({ ...draft, title: "Q", options: ["A", "B"], ...changes }, NOW);
  assert.deepEqual(check({}), {});
  assert.ok(check({ title: "  " }).title);
  assert.ok(check({ title: "é".repeat(300) }).title, "counts bytes, not characters");
  assert.ok(check({ options: ["A", " "] }).options);
  assert.ok(check({ options: ["A", "a "] }).options);
  assert.ok(check({ options: ["A", "abstain"], abstain: true }).options);
  assert.ok(check({ link: "javascript:alert(1)" }).link);
  assert.ok(check({ deadline: "2026-12-28T11:59" }).deadline);
  assert.deepEqual(check({ deadline: "2026-12-28T12:01", link: "https://example.org" }), {});
});

test("needs two different voters", () => {
  assert.ok(validateMembers({ members: ["A", ""] }).members);
  assert.ok(validateMembers({ members: ["A", "B", "a"] }).members);
  assert.deepEqual(validateMembers({ members: ["A", "B"] }), {});
});

test("quorum", () => {
  assert.deepEqual([4, 5].map((n) => quorumNeeded("half", n)), [3, 3]);
  assert.deepEqual([3, 4, 5].map((n) => quorumNeeded("twoThirds", n)), [2, 3, 4]);
  assert.equal(quorumNeeded("all", 7), 7);
  assert.equal(quorumNeeded("none", 7), 0);
});

test("rejects second, late, unlisted and unmarked votes", () => {
  const rules = rulesFor("classroom");
  const { votes } = castVote(rules, [], "Alex", 0, false);
  assert.equal(votes.length, 1);
  assert.match(castVote(rules, votes, "Alex", 1, false).error, /already voted/);
  assert.match(castVote(rules, votes, "Blake", 1, true).error, /closed/);
  assert.match(castVote(rules, votes, "Mallory", 1, false).error, /not on the voter list/);
  assert.match(castVote(rules, votes, "Blake", null, false).error, /Mark a choice/);
});

test("results", () => {
  const rules = rulesFor("board");
  const kind = (choices) => tally(rules, voteAll(rules, choices)).outcome.kind;
  assert.equal(kind([0, 0]), "no-quorum");
  assert.equal(kind([0, 0, 1]), "winner");
  assert.equal(kind([0, 1, 2]), "tie");
  assert.equal(kind([2, 2, 2]), "empty");
  // Two abstentions reach the minimum but do not beat one Yes.
  const result = tally(rules, voteAll(rules, [0, 2, 2]));
  assert.deepEqual(result.counts, [1, 0, 2]);
  assert.match(result.outcome.text, /^Yes/);
});

test("rules mark what the real app cannot do yet", () => {
  const planned = (preset) => describeRules(rulesFor(preset)).filter((r) => r.planned).length;
  assert.equal(planned("classroom"), 0);
  assert.equal(planned("organizations"), 2);
  assert.equal(planned("board"), 3);
});

test("minutes list every voter and leave out unused fields", () => {
  const rules = rulesFor("board");
  const text = minutesText(rules, voteAll(rules, [0, 0, 1]), NOW);
  assert.match(text, /Alex Morgan: Yes/);
  assert.match(text, /Emery Walsh: did not vote/);
  assert.match(text, /Turnout: 3 of 5/);
  assert.doesNotMatch(text, /Link:|undefined|false/);
});
