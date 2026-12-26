//! TEST ONLY: a modified client. Writes straight to the chain and skips every coordinator
//! check, so tests can prove which rules the integrity zome enforces on its own.

use hdk::prelude::*;
use voting_integrity::{Election, EntryTypes, LinkTypes, Registration, Vote};

#[derive(Debug, Serialize, Deserialize)]
pub struct RawVoteInput {
    pub election_action: ActionHash,
    pub choice_index: u32,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct RawUpdateVoteInput {
    pub original: ActionHash,
    pub election_action: ActionHash,
    pub choice_index: u32,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct RawUpdateElectionInput {
    pub original: ActionHash,
    pub election: Election,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct RawLinkInput {
    /// Election whose create entry hash is used as link base.
    pub election_action: ActionHash,
    pub target: ActionHash,
}

fn election_base(election_action: ActionHash) -> ExternResult<EntryHash> {
    must_get_action(election_action)?
        .action()
        .entry_hash()
        .cloned()
        .ok_or_else(|| wasm_error!(WasmErrorInner::Guest("no entry hash".into())))
}

#[hdk_extern]
fn raw_register(election_action: ActionHash) -> ExternResult<ActionHash> {
    create_entry(EntryTypes::Registration(Registration { election_action }))
}

#[hdk_extern]
fn raw_vote(input: RawVoteInput) -> ExternResult<ActionHash> {
    create_entry(EntryTypes::Vote(Vote {
        election_action: input.election_action,
        choice_index: input.choice_index,
    }))
}

#[hdk_extern]
fn raw_update_vote(input: RawUpdateVoteInput) -> ExternResult<ActionHash> {
    update_entry(
        input.original,
        EntryTypes::Vote(Vote {
            election_action: input.election_action,
            choice_index: input.choice_index,
        }),
    )
}

#[hdk_extern]
fn raw_update_election(input: RawUpdateElectionInput) -> ExternResult<ActionHash> {
    update_entry(input.original, EntryTypes::Election(input.election))
}

#[hdk_extern]
fn raw_ballot_link(input: RawLinkInput) -> ExternResult<ActionHash> {
    create_link(
        election_base(input.election_action)?,
        input.target,
        LinkTypes::Ballot,
        (),
    )
}

#[hdk_extern]
fn raw_delete(action: ActionHash) -> ExternResult<ActionHash> {
    delete_entry(action)
}

/// Delete every ballot link of an election, whoever created it.
#[hdk_extern]
fn raw_delete_ballot_links(election_action: ActionHash) -> ExternResult<u32> {
    let links = get_links(
        LinkQuery::try_new(election_base(election_action)?, LinkTypes::Ballot)?,
        GetStrategy::Network,
    )?;
    let n = links.len() as u32;
    for link in links {
        delete_link(link.create_link_hash, GetOptions::network())?;
    }
    Ok(n)
}
