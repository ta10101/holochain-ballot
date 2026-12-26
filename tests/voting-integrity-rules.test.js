/**
 * Integrity rules, tested with a modified client: Bob runs the same DNA plus the `rogue`
 * coordinator (tests/fixtures/rogue), which writes without any coordinator checks.
 * Build it first: npm run build:rogue
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { dhtSync, runScenario } from "@holochain-open-dev/tryorama";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const honestApp = path.join(__dirname, "../workdir/holochain-ballot.happ");
const rogueApp = path.join(__dirname, "fixtures/rogue/holochain-ballot-rogue.happ");

const cfg = (value, seed) => ({
  appBundleSource: { type: "path", value },
  options: { networkSeed: seed },
});
const call = (player, zome_name, fn_name, payload) =>
  player.appWs.callZome({ role_name: "voting", zome_name, fn_name, payload });
const voting = (player, fn, payload) => call(player, "voting", fn, payload);
const rogue = (player, fn, payload) => call(player, "rogue", fn, payload);
const cellId = (player) => player.cells.find((c) => c.name === "voting").cell_id;

async function withAliceAndRogueBob(seed, run) {
  await runScenario(async (scenario) => {
    const [alice, bob] = await scenario.addPlayersWithApps([
      cfg(honestApp, seed),
      cfg(rogueApp, seed),
    ]);
    await scenario.shareAllAgents();
    // Only the coordinator differs, so both are in the same network.
    expect(Buffer.from(cellId(bob)[0])).toEqual(Buffer.from(cellId(alice)[0]));
    const sync = () => dhtSync([alice, bob], cellId(alice)[0], 200, 60_000);
    const createElection = async (extra = {}) => {
      const ah = await voting(alice, "create_election", {
        title: "Integrity",
        options: ["A", "B"],
        ...extra,
      });
      await sync();
      return ah;
    };
    await run({ alice, bob, sync, createElection });
  });
}

test("integrity: registration and one vote per agent", async () => {
  await withAliceAndRogueBob("holochain_ballot_integrity_vote", async ({ bob, createElection }) => {
    const election_action = await createElection();
    const other = await createElection({ title: "Other election" });
    const vote = (choice_index, election = election_action) =>
      rogue(bob, "raw_vote", { election_action: election, choice_index });

    await expect.soft(vote(0)).rejects.toThrow(/must register before voting/i);
    await rogue(bob, "raw_register", election_action);
    await expect
      .soft(rogue(bob, "raw_register", election_action))
      .rejects.toThrow(/already registered/i);
    await vote(0);
    await expect.soft(vote(0)).rejects.toThrow(/already voted/i);
    await expect.soft(vote(1)).rejects.toThrow(/already voted/i);

    // Each election is counted separately.
    await expect.soft(vote(0, other)).rejects.toThrow(/must register before voting/i);
    await rogue(bob, "raw_register", other);
    await vote(1, other);
  });
});

test("integrity: allowlist applies to registration", async () => {
  await withAliceAndRogueBob("holochain_ballot_integrity_allow", async (ctx) => {
    const { alice, bob, createElection } = ctx;
    const election = await createElection({ allowed_voters: [cellId(alice)[1]] });
    await voting(alice, "register_voter", election);
    await expect.soft(rogue(bob, "raw_register", election)).rejects.toThrow(/allowlist/i);
  });
});

test("integrity: votes cannot be changed, removed or miscounted", async () => {
  await withAliceAndRogueBob("holochain_ballot_integrity_tamper", async (ctx) => {
    const { alice, bob, sync, createElection } = ctx;
    const election_action = await createElection();
    const other = await createElection({ title: "Other election" });
    for (const p of [alice, bob]) await voting(p, "register_voter", election_action);
    const aliceVote = await voting(alice, "cast_vote", { election_action, choice_index: 0 });
    const bobVote = await voting(bob, "cast_vote", { election_action, choice_index: 1 });
    await sync();

    await expect
      .soft(rogue(bob, "raw_update_vote", { original: bobVote, election_action, choice_index: 0 }))
      .rejects.toThrow(/cannot be updated/i);
    await expect.soft(rogue(bob, "raw_delete", bobVote)).rejects.toThrow(/cannot be deleted/i);
    await expect.soft(rogue(bob, "raw_delete", aliceVote)).rejects.toThrow(/cannot be deleted/i);
    await expect
      .soft(rogue(bob, "raw_delete_ballot_links", election_action))
      .rejects.toThrow(/cannot be deleted/i);
    await expect
      .soft(rogue(bob, "raw_ballot_link", { election_action, target: aliceVote }))
      .rejects.toThrow(/own/i);
    await expect
      .soft(rogue(bob, "raw_ballot_link", { election_action: other, target: bobVote }))
      .rejects.toThrow(/different election/i);

    // Linking your own vote again is harmless: the tally counts each vote once.
    await rogue(bob, "raw_ballot_link", { election_action, target: bobVote });
    await sync();
    for (const p of [alice, bob]) {
      const tally = await voting(p, "get_tally", election_action);
      expect.soft(tally.counts).toEqual([1, 1]);
      expect.soft(tally.vote_action_hashes).toHaveLength(2);
      expect.soft((await voting(p, "get_tally", other)).counts).toEqual([0, 0]);
    }
  });
});

test("an election creator cannot relabel votes by updating the election", async () => {
  await withAliceAndRogueBob("holochain_ballot_election_update", async ({ alice, bob, sync }) => {
    const election_action = await voting(bob, "create_election", {
      title: "Original",
      options: ["A", "B"],
    });
    await sync();
    await voting(alice, "register_voter", election_action);
    await voting(alice, "cast_vote", { election_action, choice_index: 0 });
    await sync();

    await rogue(bob, "raw_update_election", {
      original: election_action,
      election: {
        title: "Changed",
        options: ["B", "A", "C"],
        phase: "closed",
        allowed_voters: null,
        max_registrations: null,
      },
    });
    await sync();

    // The new phase applies, so Alice has seen the update.
    await expect
      .soft(voting(alice, "cast_vote", { election_action, choice_index: 0 }))
      .rejects.toThrow(/voting is not open/i);
    for (const p of [alice, bob]) {
      const tally = await voting(p, "get_tally", election_action);
      expect.soft(tally.title).toBe("Original");
      expect.soft(tally.options).toEqual(["A", "B"]);
      expect.soft(tally.counts).toEqual([1, 0]);
    }
  });
});
