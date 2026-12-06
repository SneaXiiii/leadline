/** What people who can't import see on the import pages. */
export function CannotImport() {
  return (
    <main className="flex flex-col gap-2">
      <h1 className="text-2xl font-semibold tracking-tight">Import</h1>
      <p className="text-muted-foreground">
        Only admins and managers can import sheets. Ask one of them to import it for you.
      </p>
    </main>
  );
}
