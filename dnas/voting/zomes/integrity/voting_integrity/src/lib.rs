//! Integrity zome: `Election`, `Registration`, `Vote` + validation rules.

use hdi::prelude::*;

/// Bounds to limit DHT spam / oversized entries (coordinator mirrors for early errors).
pub const MAX_ELECTION_TITLE_BYTES: usize = 512;
pub const MAX_ELECTION_OPTIONS: usize = 64;
pub const MAX_OPTION_TEXT_BYTES: usize = 256;
/// Cap for invite-only elections (`Election::allowed_voters`).
pub const MAX_ALLOWLIST_VOTERS: usize = 2048;
/// Upper bound for [`Election::max_registrations`] when set (coordinator + integrity).
pub const MAX_ELECTION_REGISTRATIONS_CAP: u32 = 50_000;

/// Lifecycle phase stored on [`Election`]. Default is [`ElectionPhase::Active`] for backward compatibility.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum ElectionPhase {
    /// Legacy: registration and voting both allowed (v0 behavior).
    #[default]
    Active,
    Draft,
    OpenRegistration,
    OpenVoting,
    Closed,
}

#[hdk_entry_helper]
pub struct Election {
    pub title: String,
    pub options: Vec<String>,
    #[serde(default)]
    pub phase: ElectionPhase,
    #[serde(default)]
    pub allowed_voters: Option<Vec<AgentPubKey>>,
    /// Optional cap on how many distinct agents may register (`None` = no limit).
    #[serde(default)]
    pub max_registrations: Option<u32>,
}

#[hdk_entry_helper]
pub struct Registration {
    pub election_action: ActionHash,
}

#[hdk_entry_helper]
pub struct Vote {
    pub election_action: ActionHash,
    pub choice_index: u32,
}

#[hdk_entry_types]
#[unit_enum(UnitEntryTypes)]
pub enum EntryTypes {
    #[entry_type(required_validations = 5)]
    Election(Election),
    #[entry_type(required_validations = 5)]
    Registration(Registration),
    #[entry_type(required_validations = 5)]
    Vote(Vote),
}

#[hdk_link_types]
pub enum LinkTypes {
    /// Election entry → Vote create action (ballot).
    Ballot,
    /// Election entry → Registration create action.
    VoterRegistration,
}

fn validate_election_entry(e: &Election) -> ValidateCallbackResult {
    if e.title.trim().is_empty() || e.options.len() < 2 {
        return ValidateCallbackResult::Invalid(
            "election needs a title and at least two options".into(),
        );
    }
    if e.title.len() > MAX_ELECTION_TITLE_BYTES {
        return ValidateCallbackResult::Invalid("election title too long".into());
    }
    if e.options.len() > MAX_ELECTION_OPTIONS {
        return ValidateCallbackResult::Invalid("too many election options".into());
    }
    if e.options.iter().any(|o| o.trim().is_empty()) {
        return ValidateCallbackResult::Invalid("election options must be non-empty".into());
    }
    if e.options
        .iter()
        .any(|o| o.len() > MAX_OPTION_TEXT_BYTES)
    {
        return ValidateCallbackResult::Invalid("an election option is too long".into());
    }
    if let Some(ref keys) = e.allowed_voters {
        if keys.len() > MAX_ALLOWLIST_VOTERS {
            return ValidateCallbackResult::Invalid("allowed_voters list too large".into());
        }
    }
    if let Some(n) = e.max_registrations {
        if n < 1 {
            return ValidateCallbackResult::Invalid(
                "max_registrations must be at least 1 when set".into(),
            );
        }
        if n > MAX_ELECTION_REGISTRATIONS_CAP {
            return ValidateCallbackResult::Invalid("max_registrations exceeds cap".into());
        }
    }
    ValidateCallbackResult::Valid
}

#[hdk_extern]
fn genesis_self_check(_data: GenesisSelfCheckData) -> ExternResult<ValidateCallbackResult> {
    Ok(ValidateCallbackResult::Valid)
}

fn invalid(reason: &str) -> ExternResult<ValidateCallbackResult> {
    Ok(ValidateCallbackResult::Invalid(reason.into()))
}

/// Decode an entry of this zome. `None` for system entries and for undecodable content.
fn decode_entry(action: &Action, entry: &Entry) -> Option<EntryTypes> {
    let def = action.app_entry_def()?;
    EntryTypes::deserialize_from_type(def.zome_index, def.entry_index, entry)
        .ok()
        .flatten()
}

/// The election's create record. `None` unless `election_action` is that create action: an
/// update hash would be a second id for the same election and get around the per-election rules.
fn election_create(election_action: &ActionHash) -> ExternResult<Option<(EntryHash, Election)>> {
    let record = must_get_valid_record(election_action.clone())?;
    let ActionData::Create(create) = &record.action().data else {
        return Ok(None);
    };
    Ok(match record.entry().as_option() {
        Some(entry) => match decode_entry(record.action(), entry) {
            Some(EntryTypes::Election(election)) => Some((create.entry_hash.clone(), election)),
            _ => None,
        },
        None => None,
    })
}

/// Whether the author has already registered and voted in this election, looking only at their
/// own chain before `action`. That range is fixed by `action`, so every validator agrees.
/// Deleted entries still count, because their create actions stay on the chain.
fn prior_participation(
    action: &Action,
    election_action: &ActionHash,
) -> ExternResult<(bool, bool)> {
    let (mut registered, mut voted) = (false, false);
    let Some(prev) = action.prev_action() else {
        return Ok((registered, voted));
    };
    let activity =
        must_get_agent_activity(action.author().clone(), ChainFilter::new(prev.clone()))?;
    for item in activity {
        let earlier = &item.action.hashed.content;
        let (Some(_), Some(entry_hash)) = (earlier.app_entry_def(), earlier.entry_hash()) else {
            continue;
        };
        let entry = must_get_entry(entry_hash.clone())?;
        match decode_entry(earlier, &entry.content) {
            Some(EntryTypes::Registration(r)) if r.election_action == *election_action => {
                registered = true
            }
            Some(EntryTypes::Vote(v)) if v.election_action == *election_action => voted = true,
            _ => {}
        }
    }
    Ok((registered, voted))
}

fn validate_registration(action: &Action, r: &Registration) -> ExternResult<ValidateCallbackResult> {
    let Some((_, election)) = election_create(&r.election_action)? else {
        return invalid("registration must reference an election create action");
    };
    if let Some(allowed) = &election.allowed_voters {
        if !allowed.contains(action.author()) {
            return invalid("agent is not on the election allowlist");
        }
    }
    let (registered, _) = prior_participation(action, &r.election_action)?;
    if registered {
        return invalid("this agent is already registered for this election");
    }
    Ok(ValidateCallbackResult::Valid)
}

fn validate_vote(action: &Action, v: &Vote) -> ExternResult<ValidateCallbackResult> {
    let Some((_, election)) = election_create(&v.election_action)? else {
        return invalid("vote must reference an election create action");
    };
    if (v.choice_index as usize) >= election.options.len() {
        return invalid("choice_index out of range for this election");
    }
    let (registered, voted) = prior_participation(action, &v.election_action)?;
    if !registered {
        return invalid("agent must register before voting in this election");
    }
    if voted {
        return invalid("this agent already voted in this election");
    }
    Ok(ValidateCallbackResult::Valid)
}

fn validate_entry(action: &Action, entry: &Entry) -> ExternResult<ValidateCallbackResult> {
    if action.app_entry_def().is_none() {
        return Ok(ValidateCallbackResult::Valid);
    }
    let is_update = matches!(action.data, ActionData::Update(_));
    match decode_entry(action, entry) {
        Some(EntryTypes::Election(e)) => Ok(validate_election_entry(&e)),
        Some(_) if is_update => invalid("registrations and votes cannot be updated"),
        Some(EntryTypes::Registration(r)) => validate_registration(action, &r),
        Some(EntryTypes::Vote(v)) => validate_vote(action, &v),
        None => invalid("entry content does not match its type"),
    }
}

/// A ballot or registration link must go from the election to the link author's own entry.
fn validate_create_link(
    author: &AgentPubKey,
    link: &CreateLinkData,
) -> ExternResult<ValidateCallbackResult> {
    let Some(link_type) = LinkTypes::from_type(link.zome_index, link.link_type)? else {
        return Ok(ValidateCallbackResult::Valid);
    };
    let Some(target) = link.target_address.clone().into_action_hash() else {
        return invalid("link target must be an action hash");
    };
    let record = must_get_valid_record(target)?;
    if record.action().author() != author {
        return invalid("agents may only link their own registration or vote");
    }
    let entry = record
        .entry()
        .as_option()
        .and_then(|entry| decode_entry(record.action(), entry));
    let election_action = match (link_type, entry) {
        (LinkTypes::Ballot, Some(EntryTypes::Vote(v))) => v.election_action,
        (LinkTypes::VoterRegistration, Some(EntryTypes::Registration(r))) => r.election_action,
        _ => return invalid("link target has the wrong entry type"),
    };
    match election_create(&election_action)? {
        Some((ref base, _)) if link.base_address == AnyLinkableHash::from(base.clone()) => Ok(ValidateCallbackResult::Valid),
        _ => invalid("link base belongs to a different election than its target"),
    }
}

fn validate_delete(deletes_address: &ActionHash) -> ExternResult<ValidateCallbackResult> {
    let deleted = must_get_action(deletes_address.clone())?;
    if deleted.action().app_entry_def().is_some() {
        return invalid("elections, registrations and votes cannot be deleted");
    }
    Ok(ValidateCallbackResult::Valid)
}

/// The rules hang off the action, not the op type, so every authority that stores part of a
/// record reaches the same verdict.
#[hdk_extern]
fn validate(op: Op) -> ExternResult<ValidateCallbackResult> {
    let (action, entry) = match op {
        Op::CreateRecord(CreateRecord { record }) => {
            let (signed, entry) = record.into_inner();
            (signed.hashed.content, entry.into_option())
        }
        Op::CreateEntry(CreateEntry { action, entry }) => (action.hashed.content, Some(entry)),
        Op::Update(Update { update, new_entry }) => (update.hashed.content, new_entry),
        Op::Delete(Delete { delete }) => (delete.hashed.content, None),
        Op::CreateLink(CreateLink { create_link }) => (create_link.hashed.content, None),
        Op::DeleteLink(DeleteLink { delete_link, .. }) => (delete_link.hashed.content, None),
        // Chain authorities may not hold the entry; the authorities above enforce the rules.
        Op::AgentActivity(_) => return Ok(ValidateCallbackResult::Valid),
    };
    match (&action.data, &entry) {
        (ActionData::Create(_) | ActionData::Update(_), Some(entry)) => {
            validate_entry(&action, entry)
        }
        (ActionData::CreateLink(link), _) => validate_create_link(action.author(), link),
        (ActionData::DeleteLink(_), _) => invalid("ballot and registration links cannot be deleted"),
        (ActionData::Delete(d), _) => validate_delete(&d.deletes_address),
        _ => Ok(ValidateCallbackResult::Valid),
    }
}
