import type { ExtensionCommandContext } from "@oh-my-pi/pi-coding-agent";
import { stringWidth, stripANSI } from "bun";
import type { PinState } from "./state.ts";

type PinChoice = { kind: "add" } | { kind: "entry"; entryId: number };

/** Text of the row that creates an entry. */
const ADD_LABEL = "Add a new pin";
/** Text of the row that closes the list. */
const CLOSE_LABEL = "Close";

// The picker uses columns for its frame, row padding, and selection marker.
const PICKER_CHROME_COLUMNS = 10;
const DEFAULT_TERMINAL_COLUMNS = 80;
const GRAPHEMES = new Intl.Segmenter();

function pinLabel(entryId: number, body: string, columns: number): string {
  const id = `#${entryId}`;
  const room = columns - id.length - 1;
  if (room < 1) return id;

  const preview = stripANSI(body).replace(/\s+/gu, " ").trim();
  if (preview === "") return id;
  if (stringWidth(preview) <= room) return `${id} ${preview}`;

  let remaining = room - 1; // Reserve one column for the ellipsis.
  let end = 0;
  for (const { segment, index } of GRAPHEMES.segment(preview)) {
    const width = stringWidth(segment);
    if (width > remaining) break;
    remaining -= width;
    end = index + segment.length;
  }
  return `${id} ${preview.slice(0, end).trimEnd()}…`;
}

/** Ask for one row of the entry list. */
export async function selectEntry(
  ctx: ExtensionCommandContext,
  state: PinState,
  title: string,
): Promise<PinChoice | undefined> {
  const { entries } = state;
  const { stdout } = process;
  while (true) {
    const columns = stdout.columns || DEFAULT_TERMINAL_COLUMNS;
    const labels = [ADD_LABEL];
    const entryIdsByLabel = new Map<string, number>();
    for (const { entryId, body } of entries) {
      const label = pinLabel(entryId, body, columns - PICKER_CHROME_COLUMNS);
      labels.push(label);
      entryIdsByLabel.set(label, entryId);
    }
    labels.push(CLOSE_LABEL);

    const controller = new AbortController();
    const onResize = () => {
      if ((stdout.columns || DEFAULT_TERMINAL_COLUMNS) < columns) controller.abort();
    };
    stdout.on("resize", onResize);
    let selected: string | undefined;
    try {
      selected = await ctx.ui.select(title, labels, { signal: controller.signal });
    } finally {
      stdout.off("resize", onResize);
    }

    // The host cannot change an open picker's labels. Only retry our own cancellation.
    if (selected === undefined && controller.signal.aborted) continue;
    if (selected === undefined || selected === CLOSE_LABEL) return undefined;
    if (selected === ADD_LABEL) return { kind: "add" };
    const entryId = entryIdsByLabel.get(selected);
    return entryId === undefined ? undefined : { kind: "entry", entryId };
  }
}
