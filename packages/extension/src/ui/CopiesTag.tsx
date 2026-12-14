/**
 * How many elements on this page the same source line drew.
 *
 * A style edit lands in that line, so it restyles all of them. Counted on the
 * page and worded that way: the component may be used on other routes too.
 * Absent on pins written before the count existed, and silent at one.
 */
export function CopiesTag({ count }: { count: number | undefined }) {
  if (!count || count < 2) return null;
  return (
    <span
      className="pin-copies"
      title={`${count} elements on this page share this code. A style change can affect all of them`}
    >
      {count} on this page
    </span>
  );
}
