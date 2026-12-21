import { splitHighlight } from '@helpdesk/shared';

/** Text from the search with its matches in `<mark>` (no raw HTML: the API sends markers). */
export function Highlighted({ text }: { text: string }) {
  return (
    <>
      {splitHighlight(text).map((part, i) =>
        part.match ? (
          <mark key={i} className="rounded-[3px] bg-warn-soft px-px text-inherit">
            {part.text}
          </mark>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

/** The matching passage of the description, when the match is not only in the subject. */
export function SearchSnippet({ snippet }: { snippet: string | null | undefined }) {
  if (!snippet) return null;
  return (
    <span className="block truncate text-[12.5px] text-ink-2">
      …<Highlighted text={snippet} />…
    </span>
  );
}
