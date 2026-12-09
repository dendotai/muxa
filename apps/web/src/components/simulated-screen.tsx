import { type KeyboardEvent, useReducer, useRef } from "react";
import {
  act,
  frame,
  initialScreen,
  keyAction,
  processListTitle,
  type Row,
  type Span,
  sampleProject,
} from "@/simulated-screen";

const title = processListTitle(sampleProject.dir, sampleProject.rootPackageJson);

function Text({ span, className }: { span: Span; className?: string }) {
  return (
    <span
      className={className}
      style={{
        color: span.color,
        background: span.ground,
        fontWeight: span.bold ? 700 : undefined,
      }}
    >
      {span.text}
    </span>
  );
}

function RowText({ row }: { row: Row }) {
  // biome-ignore lint/suspicious/noArrayIndexKey: a row's spans have no identity but their place
  return row.map((span, index) => <Text key={index} span={span} />);
}

export function SimulatedScreen() {
  const [state, dispatch] = useReducer(act, initialScreen);
  const screen = useRef<HTMLDivElement>(null);
  const shown = frame(state, title);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const action = keyAction(event.key);
    if (!action) return;
    event.preventDefault();
    dispatch(action);
  };

  return (
    <div
      className="muxa-screen"
      ref={screen}
      role="application"
      aria-label="The muxa screen, simulated"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the screen takes keys as the real muxa does, so it must take focus
      tabIndex={0}
      style={{ background: shown.ground }}
      onKeyDown={onKeyDown}
      onFocus={() => dispatch({ type: "focus" })}
      onBlur={() => dispatch({ type: "blur" })}
    >
      <div className="screen-top-line" style={{ background: shown.topLine.ground }}>
        <RowText row={shown.topLine.row} />
      </div>
      <div className="screen-panes">
        <div
          className="screen-box process-list"
          style={{ borderColor: shown.processList.border, background: shown.ground }}
        >
          <Text className="screen-box-title" span={shown.processList.title} />
          {shown.processList.rows.map(({ tabName, ground, label, status }) => (
            <button
              key={tabName}
              type="button"
              className="process-row"
              // The screen itself is the one stop of the Tab key; a row is reached with j and k
              tabIndex={-1}
              style={{ background: ground }}
              onClick={() => {
                dispatch({ type: "select", tabName });
                // Safari gives a clicked button no focus, and the keys go to the screen
                screen.current?.focus();
              }}
            >
              <Text span={label} />
              <Text span={status} />
            </button>
          ))}
        </div>
        <div
          className="screen-box process-output"
          style={{ borderColor: shown.output.border, background: shown.ground }}
        >
          <Text className="screen-box-title" span={shown.output.title} />
          {shown.output.rows.map((row, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the pane has a fixed count of rows
            <div key={index} className="screen-row">
              <RowText row={row} />
            </div>
          ))}
        </div>
      </div>
      <div
        className="screen-box help-line"
        style={{ borderColor: shown.help.border, background: shown.ground }}
      >
        <Text className="screen-box-title" span={shown.help.title} />
        <div className="screen-row">
          <RowText row={shown.help.row} />
        </div>
      </div>
    </div>
  );
}
