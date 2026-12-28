import { useEffect, useState } from "react";
import { Ballot } from "./Ballot.jsx";
import { castVote, minutesText, tally } from "./model.js";

function saveMinutes(rules, votes, closedAt) {
  const url = URL.createObjectURL(new Blob([minutesText(rules, votes, closedAt)], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "vote-record.txt";
  a.click();
  URL.revokeObjectURL(url);
}

/** Simulated voting after the rules are locked: one person plays every voter. */
export function VotingRoom({ rules, headingRef, onRestart }) {
  const [votes, setVotes] = useState([]);
  const [voter, setVoter] = useState(rules.members[0]);
  const [mark, setMark] = useState(null);
  const [closedAt, setClosedAt] = useState(null);
  const [message, setMessage] = useState(null);

  const closed = closedAt !== null;
  // Bring the result into view, which matters most on small screens.
  useEffect(() => {
    if (closed) headingRef.current?.focus();
  }, [closed, headingRef]);

  const voteOf = (member) => votes.find((v) => v.member === member);
  const nextVoter = (list) => rules.members.find((m) => !list.some((v) => v.member === m));
  const result = tally(rules, votes);
  const mostVotes = Math.max(1, ...result.counts);

  function selectVoter(member) {
    setVoter(member);
    setMark(voteOf(member)?.choice ?? null);
    setMessage(null);
  }

  function cast() {
    const attempt = castVote(rules, votes, voter, mark, closed);
    if (attempt.error) {
      setMessage({ bad: true, text: attempt.error });
      // Show the recorded vote again, not the rejected one.
      if (closed || voteOf(voter)) setMark(voteOf(voter)?.choice ?? null);
      return;
    }
    setVotes(attempt.votes);
    setMessage({ text: `${voter} voted ${rules.options[mark]}.` });
    const next = nextVoter(attempt.votes);
    if (next) {
      setVoter(next);
      setMark(null);
    }
  }

  function castRest() {
    let list = votes;
    rules.members.forEach((member, i) => {
      const attempt = castVote(rules, list, member, (i * i + i) % 3 === 0 ? 0 : i % rules.options.length, false);
      if (attempt.votes) list = attempt.votes;
    });
    setVotes(list);
    setMark(list.find((v) => v.member === voter).choice);
    setMessage({ text: "Everyone has voted, using made-up choices." });
  }

  function close() {
    setClosedAt(new Date());
    const late = nextVoter(votes);
    if (late) {
      setVoter(late);
      setMark(null);
    }
    setMessage(null);
  }

  const hasVoted = Boolean(voteOf(voter));
  const castLabel = closed ? `Try a late vote as ${voter}` : hasVoted ? `Try to vote again as ${voter}` : `Cast vote as ${voter}`;

  return (
    <div className={closed ? "setup-columns" : "setup-columns is-voting"}>
      <div className="setup-main">
        <h1 ref={headingRef} tabIndex={-1}>
          {closed ? "Voting has closed" : "Voting is open"}
        </h1>
        <p className="setup-lead">
          {closed
            ? "Here is the result and how each voter voted."
            : "In the real app, each voter would use their own device. Here you play all of them: pick a name, mark the ballot and cast the vote."}
        </p>

        {closed && (
          <p className={`outcome is-${result.outcome.kind}`} role="status">
            {result.outcome.text}
          </p>
        )}

        <h2>
          {result.turnout} of {rules.members.length} voted
          {result.needed > 0 && `, ${result.needed} needed`}
        </h2>
        <dl className="counts">
          {rules.options.map((option, i) => (
            <div key={option}>
              <dt>{option}</dt>
              <dd>
                <span className="count-bar" style={{ width: `${(result.counts[i] / mostVotes) * 100}%` }} aria-hidden="true" />
                <span className="count-number">{result.counts[i]}</span>
              </dd>
            </div>
          ))}
        </dl>

        <h2 id="voters-heading">Voters</h2>
        <ul className="voters" aria-labelledby="voters-heading">
          {rules.members.map((member) => {
            const vote = voteOf(member);
            return (
              <li key={member}>
                <button type="button" aria-pressed={member === voter} onClick={() => selectVoter(member)}>
                  <span>{member}</span>
                  <span className="voter-choice">
                    {vote ? rules.options[vote.choice] : closed ? "Did not vote" : "Not voted yet"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="actions">
          {!closed && (
            <button type="button" className="primary" onClick={close}>
              Close voting
            </button>
          )}
          {!closed && votes.length < rules.members.length && (
            <button type="button" onClick={castRest}>
              Fill in the remaining votes
            </button>
          )}
          {closed && rules.minutes && (
            <button type="button" className="primary" onClick={() => saveMinutes(rules, votes, closedAt)}>
              Save record for the minutes
            </button>
          )}
          <button type="button" onClick={onRestart}>
            Set up another vote
          </button>
        </div>
      </div>

      <div className="setup-side">
        <Ballot
          {...rules}
          locked
          voter={voter}
          marked={mark}
          onMark={setMark}
          footer={
            <button type="button" className="ballot-cast" onClick={cast}>
              {castLabel}
            </button>
          }
        />
        <p className={message?.bad ? "message is-bad" : "message"} role="status">
          {message?.text}
        </p>
      </div>
    </div>
  );
}
