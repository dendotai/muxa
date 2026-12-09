export type Span = { text: string; color?: string; ground?: string; bold?: boolean };

/** One line of the screen. A blank line has no span. */
export type Row = Span[];

// The colours the real muxa screen draws with; `screen-capture.test.ts` in packages/muxa compares them with a capture.
export const colors = {
  ground: "#161b22",
  text: "#d1d7e0",
  dim: "#9198a1",
  border: "#3d444d",
  focusedBorder: "#6caeff",
  title: "#9198a1",
  focusedTitle: "#f0f6fc",
  selectedRow: "#424a57",
  statusUp: "#56d364",
  statusDown: "#a3acb8",
  failed: "#ffa198",
  topLineGround: "#2b333d",
  menuIcon: "#ffffff",
  menuIconGround: "#275193",
  projectName: "#bc8cff",
  key: "#e3b341",
  link: "#6caeff",
} as const;
