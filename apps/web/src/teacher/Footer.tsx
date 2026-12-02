export const GOBLINS_URL = "https://goblins.com";

/** Where this free tool comes from, and the way to the full product. */
export function Footer() {
  return (
    <footer className="footer">
      Autograder is free, from{" "}
      <a href={GOBLINS_URL} target="_blank" rel="noreferrer">
        Goblins
      </a>
      , the AI math tutor that gives every student feedback while they work.
    </footer>
  );
}
