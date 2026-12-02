import { MAX_CRITERIA, MAX_POINTS, pointsOf } from "@autograder/shared";
import { type CriterionRow, clampPoints, emptyCriterion, type ProblemCard } from "./draft.ts";

/** One problem in the editor: its prompt, its correct answer, and its rubric. */
export function ProblemEditor(props: {
  readonly number: number;
  readonly problem: ProblemCard;
  readonly removable: boolean;
  readonly onChange: (patch: Partial<ProblemCard>) => void;
  readonly onRemove: () => void;
}) {
  const { problem, onChange } = props;

  function changeRow(key: string, patch: Partial<CriterionRow>) {
    const rubric = problem.rubric.map((row) => {
      if (row.key !== key) return row;
      return { ...row, ...patch };
    });
    onChange({ rubric });
  }

  return (
    <li className="problem">
      <span className="problem-number" aria-hidden="true">
        {props.number}
      </span>
      <div className="problem-body">
        <label className="field">
          <span>Problem {props.number}</span>
          <textarea
            rows={2}
            maxLength={2000}
            value={problem.prompt}
            placeholder="Solve for x: 3x + 5 = 20"
            onChange={(event) => onChange({ prompt: event.target.value })}
          />
        </label>
        <label className="field">
          <span>Correct answer (students never see it)</span>
          <input
            type="text"
            maxLength={2000}
            value={problem.answer}
            placeholder="x = 5"
            onChange={(event) => onChange({ answer: event.target.value })}
          />
        </label>

        <div className="rubric">
          <div className="rubric-head">
            <span>Rubric: what the work should show</span>
            <span className="rubric-total">/ {pointsOf(problem.rubric)}</span>
          </div>
          {problem.rubric.map((row) => (
            <div className="rubric-row" key={row.key}>
              <input
                type="text"
                maxLength={300}
                value={row.description}
                placeholder="Subtracts 5 from both sides"
                aria-label="What the work should show"
                onChange={(event) => changeRow(row.key, { description: event.target.value })}
              />
              <input
                className="points"
                type="number"
                min={1}
                max={MAX_POINTS}
                value={row.points}
                aria-label="Points"
                onChange={(event) =>
                  changeRow(row.key, { points: clampPoints(event.target.valueAsNumber) })
                }
              />
              <button
                type="button"
                className="icon-button"
                aria-label="Remove this rubric line"
                disabled={problem.rubric.length === 1}
                onClick={() =>
                  onChange({ rubric: problem.rubric.filter((other) => other.key !== row.key) })
                }
              >
                ×
              </button>
            </div>
          ))}
          <div className="problem-actions">
            <button
              type="button"
              className="text-button"
              disabled={problem.rubric.length >= MAX_CRITERIA}
              onClick={() => onChange({ rubric: [...problem.rubric, emptyCriterion()] })}
            >
              + Add a rubric line
            </button>
            <RemoveProblem show={props.removable} onRemove={props.onRemove} />
          </div>
        </div>
      </div>
    </li>
  );
}

function RemoveProblem({ show, onRemove }: { show: boolean; onRemove: () => void }) {
  if (!show) return null;
  return (
    <button type="button" className="text-button quiet" onClick={onRemove}>
      Remove problem
    </button>
  );
}
