export function ErrorState({ error }: { error: Error }) {
  return (
    <div className="state state--error" role="alert">
      <p className="state__text">{error.message}</p>
    </div>
  );
}
