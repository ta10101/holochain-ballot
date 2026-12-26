# Vote path — invariants and edge cases (P2)

This doc satisfies **P2.1** in [ROADMAP.md](ROADMAP.md). Pair it with [TALLY_AUDIT.md](TALLY_AUDIT.md) for recounts and [LIMITS.md](LIMITS.md) for caps.

## Stable identifiers

- **`election_action` / `election_create_action`:** the **`ActionHash` of the original `create_entry`** for the election. Registration, vote, tally, and phase advances all key off this hash (even after the creator updates election state with `update_entry`).
- **Link base:** `VoterRegistration` and `Ballot` links are anchored to the **`EntryHash` from that create action** (not from updated election entry hashes).

- **Link target:** both link types point at the **`ActionHash`** of the voter's own `Registration` / `Vote` create action. Entry hashes are not usable here: registrations for one election, and votes for the same option, have identical content and share one entry hash.

## Intended flow

1. **Create** — `create_election` commits an `Election` (see [ELECTION_LIFECYCLE.md](ELECTION_LIFECYCLE.md) for phases).
2. **Register** — `register_voter(election_create_action_hash)` commits `Registration` + link from election base → registration action.
3. **Vote** — `cast_vote({ election_action, choice_index })` commits `Vote` + ballot link; `choice_index` indexes into **`Election.options` from the create record**, in both the coordinator and integrity.
4. **Tally** — `get_tally(election_create_action_hash)` aggregates ballot links and returns counts + `vote_action_hashes`.

## Invariants (coordinator + integrity)

| Invariant | Where enforced |
|-----------|----------------|
| Election has non-empty title, ≥ 2 options, option strings within global bounds | Integrity `Election`; coordinator pre-check |
| `choice_index` ∈ `[0, options.len())` for the referenced election | Integrity `Vote`; coordinator |
| At most **one** `Registration` per agent per election (same initial pubkey as author) | Integrity `Registration`; coordinator (`register_voter`) |
| **Register** before **vote** | Integrity `Vote`; coordinator (`cast_vote`) |
| At most **one** `Vote` per agent per election | Integrity `Vote`; coordinator (`cast_vote`); `get_tally` counts one vote per agent |
| Registrations and votes cannot be updated; no entry or link of this DNA can be deleted | Integrity |
| Ballot / registration links go from the right election to the link author's **own** vote / registration | Integrity |
| Phase allows action (`draft` → no register/vote; `open_registration` → register only; `open_voting` → vote only; `closed` → neither; `active` → legacy both) | Coordinator |
| Allowlist: if `Election.allowed_voters` is `Some`, only listed agents may register | Integrity `Registration`; coordinator |
| Registration cap: if `Election.max_registrations` is `Some(n)`, at most **n** distinct registrants | Coordinator (after duplicate check); bounds in integrity |
| Only **election creator** may `advance_election_phase` | Coordinator |
| Election updates change **only the phase**; title, options, allowlist and registration cap always come from the create record | Coordinator (updates with other changes are accepted by integrity, but those changes are ignored) |
| Phase transitions match the allowed graph in [ELECTION_LIFECYCLE.md](ELECTION_LIFECYCLE.md) | Coordinator |

### How integrity checks "once per agent"

Validation of a `Registration` or `Vote` walks the author's **own source chain** from the action before it back to genesis (`must_get_agent_activity`). That range is fixed by the action itself, so every validator reaches the same verdict. Validation cost grows with the length of the voter's chain.

Phase and `max_registrations` stay coordinator-only: they depend on time and on other agents' data, which validators cannot check deterministically.

## Edge cases and failure modes

| Scenario | Expected behavior |
|----------|-------------------|
| Double `register_voter` | Rejected: *already registered*. |
| `cast_vote` without register | Rejected: *register as a voter…*. |
| Second `cast_vote` same agent | Rejected: *already voted*. |
| `cast_vote` wrong phase (e.g. `open_registration`) | Rejected: *voting is not open…*. |
| `register_voter` wrong phase / allowlist / cap | Rejected with corresponding guest error. |
| Wrong `expected_phase` on `advance_election_phase` | Rejected: phase changed (optimistic lock). |
| Non-creator calls `advance_election_phase` | Rejected. |
| Election update that changes title, options, allowlist or cap (modified client) | Those changes are ignored; only the new phase applies. |
| Split-brain / partial gossip | Like any DHT app: tallies reflect what the querying peer can **Get** over the network; operators should sync conductors before trusting a snapshot. |

## Explicit non-goals (v1)

- **Secret ballot** — votes are linkable to agents via DHT data relevant to validation; see [SCOPE.md](SCOPE.md#secret-ballot--high-stakes-track--go-no-go-p52) (**NO-GO** for alternate DNA here) and [SECRET_BALLOT_RESEARCH.md](SECRET_BALLOT_RESEARCH.md) (P5.1).
- **One-human-one-vote** — agents are keys; see [ELIGIBILITY.md](ELIGIBILITY.md) / [THREAT_MODEL.md](THREAT_MODEL.md).
