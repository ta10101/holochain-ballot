import { formatDeadline } from "./model.js";

/**
 * The paper ballot. It previews the rules during setup and is the thing people mark once
 * `onMark` is given. `options` may contain empty strings while the organizer is typing.
 */
export function Ballot({ title, description, link, options, deadline, locked, voter, marked = null, onMark, footer }) {
  return (
    <section className="ballot" aria-label={onMark ? `Ballot for ${voter}` : "Ballot preview"}>
      {locked && <span className="ballot-stamp">Rules locked</span>}
      <h2 className="ballot-title">{title.trim() || "Your question"}</h2>
      {description?.trim() && <p className="ballot-text">{description}</p>}
      {link?.trim() && <p className="ballot-text ballot-link">{link}</p>}

      <fieldset className="ballot-options" disabled={!onMark}>
        <legend>{voter ? `${voter}: mark one` : "Mark one"}</legend>
        {options.map((option, i) => (
          <label key={i} className={option.trim() ? "ballot-option" : "ballot-option is-empty"}>
            <input
              type="radio"
              name="ballot-choice"
              checked={marked === i}
              onChange={() => onMark?.(i)}
            />
            <span className="ballot-oval" aria-hidden="true" />
            <span>{option.trim() || `Choice ${i + 1}`}</span>
          </label>
        ))}
      </fieldset>

      {deadline && <p className="ballot-text">Closes {formatDeadline(deadline)}</p>}
      <p className="ballot-notice">This is an open vote. The group can see how you voted.</p>
      {footer}
    </section>
  );
}
