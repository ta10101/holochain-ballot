import { useEffect, useRef, useState } from "react";
import { Ballot } from "./Ballot.jsx";
import {
  ABSTAIN,
  createDraft,
  describeRules,
  lockRules,
  MAX_OPTIONS,
  presetById,
  PRESETS,
  QUORUMS,
  validateMembers,
  validateQuestion,
} from "./model.js";
import { VotingRoom } from "./VotingRoom.jsx";

const STEPS = ["Check", "Use", "Question", "Voters", "Review"];

const CHECKS = [
  { id: "secret", text: "Does anyone's vote need to stay secret?" },
  { id: "pressure", text: "Could someone be pressured or punished for how they vote?" },
  { id: "legal", text: "Is this a public election, or a vote with strict legal rules?" },
];

function Field({ id, label, hint, error, children }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {children}
      {error && (
        <p className="error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

const describedBy = (id, hint, error) =>
  [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;

/** Editable list of short text rows, used for choices and voters. */
function ListEditor({ id, legend, hint, error, items, itemName, max, onChange }) {
  const box = useRef(null);
  const focusLast = useRef(false);

  useEffect(() => {
    if (!focusLast.current) return;
    focusLast.current = false;
    const inputs = box.current.querySelectorAll("input");
    inputs[inputs.length - 1]?.focus();
  }, [items.length]);

  const add = () => {
    focusLast.current = true;
    onChange([...items, ""]);
  };

  return (
    <fieldset className="field" ref={box} aria-describedby={describedBy(id, hint, error)}>
      <legend>{legend}</legend>
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {items.map((item, i) => (
        <div className="list-row" key={i}>
          <input
            type="text"
            value={item}
            aria-label={`${itemName} ${i + 1}`}
            aria-invalid={Boolean(error)}
            onChange={(e) => onChange(items.map((old, j) => (j === i ? e.target.value : old)))}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              if (items.length < max) add();
            }}
          />
          <button
            type="button"
            aria-label={`Remove ${item.trim() || `${itemName} ${i + 1}`}`}
            onClick={() => onChange(items.filter((_, j) => j !== i))}
          >
            Remove
          </button>
        </div>
      ))}
      {items.length < max && (
        <button type="button" onClick={add}>
          Add {itemName.toLowerCase()}
        </button>
      )}
      {error && (
        <p className="error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </fieldset>
  );
}

function CheckStep({ answers, setAnswers }) {
  const bad = Object.values(answers).includes("yes");
  return (
    <>
      <p className="setup-lead">Votes here are open: everyone in the group can see how each person voted. Three questions first.</p>
      {CHECKS.map(({ id, text }) => (
        <fieldset className="field yes-no" key={id}>
          <legend>{text}</legend>
          {["no", "yes"].map((value) => (
            <label key={value}>
              <input
                type="radio"
                name={id}
                checked={answers[id] === value}
                onChange={() => setAnswers({ ...answers, [id]: value })}
              />
              {value === "yes" ? "Yes" : "No"}
            </label>
          ))}
        </fieldset>
      ))}
      <div role="status">
        {bad && (
          <div className="stop">
            <h2>This app is not right for that vote</h2>
            <p>
              It cannot keep votes secret, and it is not certified for elections. Use a secret paper ballot or a voting
              service made for this, and check which rules apply to your group.
            </p>
          </div>
        )}
      </div>
    </>
  );
}

function UseStep({ preset, choose }) {
  return (
    <fieldset className="uses">
      <legend>This fills in sensible rules. You can change them next.</legend>
      {PRESETS.map((p) => (
        <label key={p.id}>
          <input type="radio" name="use" checked={preset === p.id} onChange={() => choose(p.id)} />
          <span>
            <strong>{p.name}</strong>
            <span>{p.summary}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function QuestionStep({ draft, update, errors }) {
  const { fields } = presetById(draft.preset);
  const has = (name) => fields.includes(name);
  return (
    <>
      {draft.preset !== "custom" && <p className="setup-lead">This is example text. Replace it with your own.</p>}

      <Field id="title" label="Question" error={errors.title}>
        <input
          id="title"
          type="text"
          value={draft.title}
          aria-invalid={Boolean(errors.title)}
          aria-describedby={describedBy("title", false, errors.title)}
          onChange={(e) => update({ title: e.target.value })}
        />
      </Field>

      {has("description") && (
        <Field id="description" label={draft.preset === "board" ? "Motion text" : "Details"}>
          <textarea
            id="description"
            rows={3}
            value={draft.description}
            onChange={(e) => update({ description: e.target.value })}
          />
        </Field>
      )}

      {has("link") && (
        <Field id="link" label="Link to the proposal" error={errors.link}>
          <input
            id="link"
            type="url"
            value={draft.link}
            aria-invalid={Boolean(errors.link)}
            aria-describedby={describedBy("link", false, errors.link)}
            onChange={(e) => update({ link: e.target.value })}
          />
        </Field>
      )}

      <ListEditor
        id="options"
        legend="Choices"
        itemName="Choice"
        items={draft.options}
        max={MAX_OPTIONS}
        error={errors.options}
        onChange={(options) => update({ options })}
      />

      {has("abstain") && (
        <label className="check">
          <input type="checkbox" checked={draft.abstain} onChange={(e) => update({ abstain: e.target.checked })} />
          Add "{ABSTAIN}" as a choice
        </label>
      )}

      {has("quorum") && (
        <Field id="quorum" label="How many must vote for the result to count?">
          <select id="quorum" value={draft.quorum} onChange={(e) => update({ quorum: e.target.value })}>
            {QUORUMS.map((q) => (
              <option key={q.id} value={q.id}>
                {q.label}
              </option>
            ))}
          </select>
        </Field>
      )}

      {has("deadline") && (
        <Field id="deadline" label="Closing time" hint="Optional. In this prototype, you close the vote yourself." error={errors.deadline}>
          <input
            id="deadline"
            type="datetime-local"
            value={draft.deadline}
            aria-invalid={Boolean(errors.deadline)}
            aria-describedby={describedBy("deadline", true, errors.deadline)}
            onChange={(e) => update({ deadline: e.target.value })}
          />
        </Field>
      )}

      {has("minutes") && (
        <label className="check">
          <input type="checkbox" checked={draft.minutes} onChange={(e) => update({ minutes: e.target.checked })} />
          Offer a record for the minutes
        </label>
      )}
    </>
  );
}

function VotersStep({ draft, update, errors }) {
  const { memberWord } = presetById(draft.preset);
  const name = memberWord[0].toUpperCase() + memberWord.slice(1);
  return (
    <>
      <p className="setup-lead">Only the voters on this list can vote. Each gets one vote.</p>
      <ListEditor
        id="members"
        legend="Who can vote?"
        hint="In the real app, each voter joins with an invite from you and sends back a key that proves who they are."
        itemName={name}
        items={draft.members}
        max={Infinity}
        error={errors.members}
        onChange={(members) => update({ members })}
      />
    </>
  );
}

function ReviewStep({ draft }) {
  const rules = lockRules(draft);
  const list = describeRules(rules);
  return (
    <>
      <p className="setup-lead">Read these through. Once they are locked, nobody can change them, not even you.</p>
      <ul className="rules">
        {list.map((rule) => (
          <li key={rule.text}>
            {rule.text}
            {rule.planned && <span className="planned">Planned</span>}
          </li>
        ))}
      </ul>
      {list.some((r) => r.planned) && (
        <p className="hint">
          Rules marked "Planned" are not in the real app yet. You can try them here
          {rules.deadline ? ", but voting will not close by itself at the closing time." : "."}
        </p>
      )}
      <h2>{rules.members.length} voters</h2>
      <p className="voter-names">{rules.members.join(", ")}</p>
    </>
  );
}

const HEADINGS = [
  "Is an open vote right for you?",
  "How will you use it?",
  "What are you voting on?",
  "Who can vote?",
  "Check the rules, then lock them",
];

export function SetupApp() {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState({});
  const [preset, setPreset] = useState(null);
  // One draft per setup, so switching between setups never loses what was typed.
  const [drafts, setDrafts] = useState({});
  const [errors, setErrors] = useState({});
  const [rules, setRules] = useState(null);

  const heading = useRef(null);
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [step, rules]);

  // Runs after the effect above, so a rejected step ends with focus on the field to fix.
  const focusError = useRef(false);
  useEffect(() => {
    if (!focusError.current) return;
    focusError.current = false;
    document.querySelector("[aria-invalid=true]")?.focus();
  }, [errors]);

  const draft = drafts[preset];

  function update(changes) {
    setDrafts((all) => ({ ...all, [preset]: { ...all[preset], ...changes } }));
    // Clear only the messages for what was just edited. Abstain can also clash with a choice.
    setErrors((old) => {
      const rest = { ...old };
      for (const key of Object.keys(changes)) delete rest[key === "abstain" ? "options" : key];
      return rest;
    });
  }

  function choosePreset(id) {
    setPreset(id);
    setErrors({});
    setDrafts((all) => (all[id] ? all : { ...all, [id]: createDraft(id) }));
  }

  function go(to) {
    setErrors({});
    setStep(to);
  }

  function next() {
    const found = step === 2 ? validateQuestion(draft) : step === 3 ? validateMembers(draft) : {};
    if (Object.keys(found).length) {
      focusError.current = true;
      setErrors(found);
      return;
    }
    go(step + 1);
  }

  function lock() {
    // The closing time may have passed while this page was open.
    const found = validateQuestion(draft);
    if (Object.keys(found).length) {
      focusError.current = true;
      setStep(2);
      setErrors(found);
      return;
    }
    setRules(lockRules(draft));
  }

  function restart() {
    setRules(null);
    setDrafts({});
    setPreset(null);
    setErrors({});
    setStep(1);
  }

  const canContinue = step === 0 ? CHECKS.every((c) => answers[c.id] === "no") : step === 1 ? Boolean(preset) : true;

  return (
    <div className="setup">
      <header className="setup-header">
        <a href={import.meta.env.BASE_URL}>holochain-ballot</a>
        <p>Prototype. Voting here is simulated, and nothing is sent or saved.</p>
      </header>

      <main>
        {rules ? (
          <VotingRoom rules={rules} headingRef={heading} onRestart={restart} />
        ) : (
          <div className={draft && step > 0 ? "setup-columns" : "setup-columns is-single"}>
            <div className="setup-main">
              <ol className="steps" aria-label="Setup steps">
                {STEPS.map((name, i) => (
                  <li key={name} className={i < step ? "is-done" : undefined} aria-current={i === step ? "step" : undefined}>
                    {name}
                  </li>
                ))}
              </ol>
              <h1 ref={heading} tabIndex={-1}>
                {HEADINGS[step]}
              </h1>

              {step === 0 && <CheckStep answers={answers} setAnswers={setAnswers} />}
              {step === 1 && <UseStep preset={preset} choose={choosePreset} />}
              {step === 2 && <QuestionStep draft={draft} update={update} errors={errors} />}
              {step === 3 && <VotersStep draft={draft} update={update} errors={errors} />}
              {step === 4 && <ReviewStep draft={draft} />}

              <div className="actions">
                {step < 4 ? (
                  <button type="button" className="primary" disabled={!canContinue} onClick={next}>
                    Continue
                  </button>
                ) : (
                  <button type="button" className="primary" onClick={lock}>
                    Lock rules and open voting
                  </button>
                )}
                {step > 0 && (
                  <button type="button" onClick={() => go(step - 1)}>
                    Back
                  </button>
                )}
              </div>
            </div>

            {draft && step > 0 && (
              <div className="setup-side">
                <Ballot {...draft} options={draft.abstain ? [...draft.options, ABSTAIN] : draft.options} />
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
