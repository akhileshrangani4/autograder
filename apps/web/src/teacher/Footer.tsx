const SOURCE_URL = "https://github.com/akhileshrangani4/autograder";

/** Says the tool is free, and where its source lives. */
export function Footer() {
  return (
    <footer className="footer">
      Autograder is free and{" "}
      <a href={SOURCE_URL} target="_blank" rel="noreferrer">
        open source
      </a>
      .
    </footer>
  );
}
