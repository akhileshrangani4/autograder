/** Something went wrong, said in one sentence. Shows nothing while there is no message. */
export function Alert({ message }: { readonly message: string | undefined }) {
  if (message === undefined) return null;
  return (
    <p className="note bad" role="alert">
      {message}
    </p>
  );
}
