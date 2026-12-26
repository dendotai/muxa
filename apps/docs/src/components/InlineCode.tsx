import type { ComponentProps } from "react";

/** Short code fits beside other words on a phone's screen, so it moves to the next line whole */
const LONGEST_UNBROKEN = 30;

/** Code in a sentence or a table cell. A line breaks only inside long code, where each part gets a whole box. */
export function InlineCode({ children, className, ...props }: ComponentProps<"code">) {
  // A code block holds its coloured words as elements
  if (typeof children !== "string") {
    return (
      <code className={className} {...props}>
        {children}
      </code>
    );
  }
  const wrapping =
    children.length <= LONGEST_UNBROKEN ? "whitespace-nowrap" : "box-decoration-clone";
  return (
    <code className={className ? `${wrapping} ${className}` : wrapping} {...props}>
      {children}
    </code>
  );
}
