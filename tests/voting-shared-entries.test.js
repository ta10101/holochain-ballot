/**
 * Registrations for the same election, and votes for the same option, have identical
 * entry content and therefore share one entry hash. Each voter must still be told apart.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { dhtSync, runScenario } from "@holochain-open-dev/tryorama";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appPath = path.join(__dirname, "../workdir/holochain-ballot.happ");

function cfg(seed) {
  return {
    appBundleSource: { type: "path", value: appPath },
    options: { networkSeed: seed },
  };
}

function call(player, fn_name, payload) {
  return player.appWs.callZome({ role_name: "voting", zome_name: "voting", fn_name, payload });
}

async function setup(scenario, seed, election = {}) {
  const players = await scenario.addPlayersWithApps([cfg(seed), cfg(seed), cfg(seed)]);
  await scenario.shareAllAgents();
  const electionAh = await call(players[0], "create_election", {
    title: "Shared entries",
    options: ["A", "B"],
    ...election,
  });
  const dna = players[0].cells.find((c) => c.name === "voting")?.cell_id[0];
  const sync = () => dhtSync(players, dna, { interval: 200, timeout: 60_000 });
  await sync();
  return { players, electionAh, sync };
}

test("same-choice voters are each recognised, listed once, and cannot vote twice", async () => {
  await runScenario(async (scenario) => {
    const { players, electionAh, sync } = await setup(scenario, "holochain_ballot_shared_votes");
    // Sync after every step so each peer already holds the other voters' identical entries.
    for (const p of players) {
      await call(p, "register_voter", electionAh);
      await sync();
    }
    for (const p of players) {
      await expect(call(p, "register_voter", electionAh)).rejects.toThrow(/already registered/i);
    }
    const voteHashes = [];
    for (const p of players) {
      voteHashes.push(await call(p, "cast_vote", { election_action: electionAh, choice_index: 0 }));
      await sync();
    }
    for (const p of players) {
      await expect(
        call(p, "cast_vote", { election_action: electionAh, choice_index: 1 }),
      ).rejects.toThrow(/already voted/i);
    }
    const hex = (h) => Buffer.from(h).toString("hex");
    for (const p of players) {
      const tally = await call(p, "get_tally", electionAh);
      expect(tally.counts).toEqual([3, 0]);
      expect(tally.vote_action_hashes.map(hex).sort()).toEqual(voteHashes.map(hex).sort());
    }
  });
});

test("max_registrations counts every registrant", async () => {
  await runScenario(async (scenario) => {
    const { players, electionAh, sync } = await setup(scenario, "holochain_ballot_shared_cap", {
      max_registrations: 2,
    });
    const [alice, bob, carol] = players;
    await call(alice, "register_voter", electionAh);
    await sync();
    await call(bob, "register_voter", electionAh);
    await sync();
    await expect(call(carol, "register_voter", electionAh)).rejects.toThrow(/registration limit/i);
  });
});
