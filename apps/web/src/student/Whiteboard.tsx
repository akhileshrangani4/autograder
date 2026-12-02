import type { Mark, Point } from "@autograder/shared";
import { type MouseEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { BOARD_HEIGHT, BOARD_WIDTH, drawAll, drawMark } from "./whiteboard.ts";

const MIN_STEP = 2;

type Tool = "pen" | "eraser" | "text";

/** Where a student shows their work: pen, eraser, typed text, undo and clear. */
export function Whiteboard(props: {
  readonly marks: readonly Mark[];
  readonly onChange: (marks: readonly Mark[]) => void;
}) {
  const { marks, onChange } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<Point[]>([]);
  const [tool, setTool] = useState<Tool>("pen");
  const [typingAt, setTypingAt] = useState<Point>();
  const [typed, setTyped] = useState("");
  const [width, setWidth] = useState(0);

  // The canvas has as many pixels as the screen shows, so lines stay sharp at any size.
  useEffect(() => {
    const element = canvas.current;
    if (element === null) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const pixels = width * window.devicePixelRatio;
  const scale = pixels / BOARD_WIDTH;

  // Saved work can be on screen before the font for typed text has loaded. Draw again once it has.
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    document.fonts.ready.then(() => setFontsReady(true));
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: fontsReady only asks for a redraw.
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (ctx === null || ctx === undefined || scale === 0) return;
    drawAll(ctx, marks, scale);
  }, [marks, scale, fontsReady]);

  function pointAt(event: MouseEvent<HTMLCanvasElement>): Point {
    const box = event.currentTarget.getBoundingClientRect();
    // A tenth of a board unit is finer than any screen shows, and keeps saved work small.
    return {
      x: Math.round(((event.clientX - box.left) / box.width) * BOARD_WIDTH * 10) / 10,
      y: Math.round(((event.clientY - box.top) / box.height) * BOARD_HEIGHT * 10) / 10,
    };
  }

  function commitText() {
    if (typingAt !== undefined && typed.trim() !== "") {
      onChange([...marks, { kind: "text", at: typingAt, text: typed.trim() }]);
    }
    setTypingAt(undefined);
    setTyped("");
  }

  function down(event: PointerEvent<HTMLCanvasElement>) {
    if (tool === "text") return;
    event.currentTarget.setPointerCapture(event.pointerId);
    stroke.current = [pointAt(event)];
    drawStroke();
  }

  // The text box opens on the click, not the press: a press would take the focus straight
  // back from it. A box already open has closed itself by now, keeping what was typed.
  function click(event: MouseEvent<HTMLCanvasElement>) {
    if (tool === "text") setTypingAt(pointAt(event));
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    const last = stroke.current.at(-1);
    if (last === undefined) return;
    const point = pointAt(event);
    // A pen reports far more points than a line needs. Ones this close together add nothing.
    if (Math.hypot(point.x - last.x, point.y - last.y) < MIN_STEP) return;
    stroke.current.push(point);
    drawStroke();
  }

  function up() {
    if (stroke.current.length === 0 || tool === "text") return;
    onChange([...marks, { kind: tool, points: stroke.current }]);
    stroke.current = [];
  }

  // While the pen is down the line is drawn straight onto the canvas, without waiting for React.
  function drawStroke() {
    const ctx = canvas.current?.getContext("2d");
    if (ctx === null || ctx === undefined || tool === "text") return;
    drawMark(ctx, { kind: tool, points: stroke.current }, scale);
  }

  return (
    <div className="whiteboard">
      <div className="tools" role="toolbar" aria-label="Whiteboard tools">
        <ToolButton tool="pen" current={tool} onPick={setTool}>
          Pen
        </ToolButton>
        <ToolButton tool="eraser" current={tool} onPick={setTool}>
          Eraser
        </ToolButton>
        <ToolButton tool="text" current={tool} onPick={setTool}>
          Type
        </ToolButton>
        <span className="tools-gap" />
        <button
          type="button"
          className="tool"
          disabled={marks.length === 0}
          onClick={() => onChange(marks.slice(0, -1))}
        >
          Undo
        </button>
        <button
          type="button"
          className="tool"
          disabled={marks.length === 0}
          onClick={() => onChange([])}
        >
          Clear
        </button>
      </div>
      <div className={`board-area ${tool}`}>
        <canvas
          ref={canvas}
          width={pixels}
          height={(pixels * BOARD_HEIGHT) / BOARD_WIDTH}
          aria-label="Whiteboard. Show your work here."
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onClick={click}
        />
        <TextBox
          at={typingAt}
          scale={width / BOARD_WIDTH}
          value={typed}
          onType={setTyped}
          onDone={commitText}
        />
      </div>
    </div>
  );
}

function ToolButton(props: {
  readonly tool: Tool;
  readonly current: Tool;
  readonly onPick: (tool: Tool) => void;
  readonly children: string;
}) {
  return (
    <button
      type="button"
      className="tool"
      aria-pressed={props.tool === props.current}
      onClick={() => props.onPick(props.tool)}
    >
      {props.children}
    </button>
  );
}

/** A box to type into, placed where the student clicked. For devices with no touchscreen. */
function TextBox(props: {
  readonly at: Point | undefined;
  readonly scale: number;
  readonly value: string;
  readonly onType: (text: string) => void;
  readonly onDone: () => void;
}) {
  if (props.at === undefined) return null;
  return (
    <input
      // biome-ignore lint/a11y/noAutofocus: the student just clicked here to type.
      autoFocus
      className="board-text"
      type="text"
      maxLength={60}
      value={props.value}
      aria-label="Text to put on the whiteboard"
      style={{
        left: props.at.x * props.scale,
        top: props.at.y * props.scale,
        fontSize: 34 * props.scale,
      }}
      onChange={(event) => props.onType(event.target.value)}
      onBlur={props.onDone}
      onKeyDown={(event) => {
        if (event.key === "Enter") props.onDone();
      }}
    />
  );
}
