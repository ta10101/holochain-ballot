/**
 * Setup wizard rules, kept free of React so they can be tested with `npm test`.
 * This is a simulation: nothing here talks to a conductor.
 */

// Same limits as dnas/voting/zomes/integrity/voting_integrity/src/lib.rs
export const MAX_TITLE_BYTES = 512;
export const MAX_OPTIONS = 64;
export const MAX_OPTION_BYTES = 256;
export const MAX_MEMBERS = 2048;

export const ABSTAIN = "Abstain";

export const QUORUMS = [
  { id: "none", label: "No minimum" },
  { id: "half", label: "More than half" },
  { id: "twoThirds", label: "At least two thirds" },
  { id: "all", label: "Everyone" },
];

/** `fields` are the optional extras each setup shows. */
export const PRESETS = [
  {
    id: "organizations",
    name: "Between organizations",
    summary: "Clubs in a league, partner nonprofits or a trade association. One vote each.",
    memberWord: "organization",
    fields: ["description", "quorum", "deadline"],
    defaults: {
      title: "Move the season start to September?",
      description: "The season would open on the first Saturday in September instead of mid-August.",
      options: ["Yes", "No"],
      members: ["Riverside FC", "Hillcrest United", "Northgate Rovers", "Lakeside Athletic", "Old Mill SC"],
      quorum: "half",
      deadline: true,
    },
  },
  {
    id: "board",
    name: "Board or committee",
    summary: "Motions with named votes, a quorum and a record for the minutes.",
    memberWord: "member",
    fields: ["description", "quorum", "abstain", "minutes"],
    defaults: {
      title: "Approve the 2027 budget",
      description: "Motion to approve the 2027 budget as circulated to members.",
      options: ["Yes", "No"],
      members: ["Alex Morgan", "Blake Chen", "Casey Okafor", "Dana Ruiz", "Emery Walsh"],
      quorum: "half",
      abstain: true,
      minutes: true,
    },
  },
  {
    id: "community",
    name: "Online community",
    summary: "Open-source projects and member groups choosing between proposals.",
    memberWord: "member",
    fields: ["link", "deadline"],
    defaults: {
      title: "Which feature should we build next?",
      link: "https://example.org/proposals/12",
      options: ["Offline mode", "Dark theme", "Import and export"],
      members: ["alex", "blake", "casey", "dana", "emery", "frankie"],
      deadline: true,
    },
  },
  {
    id: "classroom",
    name: "Classroom or demo",
    summary: "Example voters and a simple question, ready to try straight away.",
    memberWord: "voter",
    fields: [],
    defaults: {
      title: "What should we have at the class party?",
      options: ["Pizza", "Tacos", "Sushi"],
      members: ["Alex", "Blake", "Casey", "Dana"],
    },
  },
  {
    id: "custom",
    name: "Custom",
    summary: "Start empty and choose every rule yourself.",
    memberWord: "member",
    fields: ["description", "link", "quorum", "deadline", "abstain", "minutes"],
    defaults: { options: ["", ""], members: [] },
  },
];

export const presetById = (id) => PRESETS.find((p) => p.id === id);

/** Local time in the format <input type="datetime-local"> uses. */
export function toLocalInput(date) {
  const two = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`;
}

export function createDraft(presetId, now = new Date()) {
  const { defaults } = presetById(presetId);
  const inAWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7, 17, 0);
  return {
    preset: presetId,
    title: "",
    description: "",
    link: "",
    quorum: "none",
    abstain: false,
    minutes: false,
    ...defaults,
    options: [...defaults.options],
    members: [...defaults.members],
    deadline: defaults.deadline ? toLocalInput(inAWeek) : "",
  };
}

const bytes = (s) => new TextEncoder().encode(s).length;
const clean = (list) => list.map((s) => s.trim()).filter(Boolean);

function firstDuplicate(list) {
  const seen = new Set();
  return list.find((item) => {
    const key = item.toLowerCase();
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
}

export function validateQuestion(draft, now = new Date()) {
  const errors = {};
  const title = draft.title.trim();
  if (!title) errors.title = "Write the question people will vote on.";
  else if (bytes(title) > MAX_TITLE_BYTES) errors.title = "Shorten the question. It is too long to store.";

  const options = clean(draft.options);
  const all = draft.abstain ? [...options, ABSTAIN] : options;
  const repeated = firstDuplicate(all);
  if (options.length < 2) errors.options = "Add at least two choices.";
  else if (all.length > MAX_OPTIONS) errors.options = `Use ${MAX_OPTIONS} choices or fewer.`;
  else if (options.some((o) => bytes(o) > MAX_OPTION_BYTES)) errors.options = "Shorten the longest choice.";
  else if (repeated) errors.options = `"${repeated}" is listed twice.`;

  if (draft.link.trim() && !/^https?:\/\/[^\s/]+/i.test(draft.link.trim())) {
    errors.link = "Start the link with https://";
  }
  if (draft.deadline && !(new Date(draft.deadline) > now)) {
    errors.deadline = "Choose a closing time in the future.";
  }
  return errors;
}

export function validateMembers(draft) {
  const members = clean(draft.members);
  const repeated = firstDuplicate(members);
  if (members.length < 2) return { members: "Add at least two voters." };
  if (members.length > MAX_MEMBERS) return { members: `Use ${MAX_MEMBERS} voters or fewer.` };
  if (repeated) return { members: `"${repeated}" is listed twice. Each voter needs their own name.` };
  return {};
}

/** The fixed rules once the organizer locks the vote. */
export function lockRules(draft) {
  const options = clean(draft.options);
  return Object.freeze({
    ...draft,
    title: draft.title.trim(),
    description: draft.description.trim(),
    link: draft.link.trim(),
    options: draft.abstain ? [...options, ABSTAIN] : options,
    members: clean(draft.members),
  });
}

export function quorumNeeded(quorum, memberCount) {
  if (quorum === "half") return Math.floor(memberCount / 2) + 1;
  if (quorum === "twoThirds") return Math.ceil((memberCount * 2) / 3);
  if (quorum === "all") return memberCount;
  return 0;
}

export function formatDeadline(value) {
  return new Date(value).toLocaleString("en", { dateStyle: "long", timeStyle: "short" });
}

/** Plain-language rules. `planned` marks what the real hApp cannot do yet. */
export function describeRules(rules) {
  const count = rules.members.length;
  const list = [
    { text: `Only the ${count} voters on the list can vote, once each.` },
    { text: "Votes cannot be changed or deleted." },
    { text: "Everyone in the group can see how each voter voted." },
    { text: "The question, choices and voter list cannot change once locked." },
  ];
  const needed = quorumNeeded(rules.quorum, count);
  if (needed) list.push({ text: `At least ${needed} of ${count} must vote for the result to count.`, planned: true });
  if (rules.abstain) list.push({ text: "Abstaining counts towards that minimum, but not towards the result.", planned: true });
  if (rules.deadline) list.push({ text: `Voting closes on ${formatDeadline(rules.deadline)}.`, planned: true });
  if (rules.minutes) list.push({ text: "The result can be saved as a record for the minutes.", planned: true });
  return list;
}

/** Returns the new list of votes, or an error explaining the rejection. */
export function castVote(rules, votes, member, choice, closed) {
  if (closed) return { error: `Voting has closed. The vote from ${member} was rejected.` };
  if (!rules.members.includes(member)) return { error: `${member} is not on the voter list.` };
  if (!(choice in rules.options)) return { error: "Mark a choice on the ballot first." };
  if (votes.some((v) => v.member === member)) {
    return { error: `${member} has already voted. The second vote was rejected.` };
  }
  return { votes: [...votes, { member, choice }] };
}

export function tally(rules, votes) {
  const counts = rules.options.map((_, i) => votes.filter((v) => v.choice === i).length);
  const needed = quorumNeeded(rules.quorum, rules.members.length);
  const contested = counts.filter((_, i) => !(rules.abstain && i === rules.options.length - 1));
  const top = Math.max(...contested);
  const leaders = rules.options.filter((_, i) => i < contested.length && counts[i] === top);

  let outcome;
  if (votes.length < needed) {
    outcome = { kind: "no-quorum", text: `No result. ${votes.length} voted and at least ${needed} were needed.` };
  } else if (top === 0) {
    outcome = { kind: "empty", text: "No result. Nobody voted for any of the choices." };
  } else if (leaders.length > 1) {
    outcome = { kind: "tie", text: `Tie between ${leaders.join(" and ")}, with ${top} each.` };
  } else {
    outcome = { kind: "winner", text: `${leaders[0]} has the most votes, with ${top}.` };
  }
  return { counts, needed, turnout: votes.length, outcome };
}

export function minutesText(rules, votes, closedAt = new Date()) {
  const result = tally(rules, votes);
  const total = rules.members.length;
  return [
    "Vote record (simulated in the holochain-ballot setup prototype)",
    "",
    `Question: ${rules.title}`,
    rules.description !== "" && `Details: ${rules.description}`,
    rules.link !== "" && `Link: ${rules.link}`,
    `Closed: ${formatDeadline(closedAt)}`,
    `Turnout: ${result.turnout} of ${total}`,
    result.needed > 0 && `Minimum needed: ${result.needed}`,
    `Result: ${result.outcome.text}`,
    "",
    "Counts",
    ...rules.options.map((o, i) => `  ${o}: ${result.counts[i]}`),
    "",
    "Votes",
    ...rules.members.map((m) => {
      const vote = votes.find((v) => v.member === m);
      return `  ${m}: ${vote ? rules.options[vote.choice] : "did not vote"}`;
    }),
    "",
  ]
    .filter((line) => typeof line === "string")
    .join("\n");
}
