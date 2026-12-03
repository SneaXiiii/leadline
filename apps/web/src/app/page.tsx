import { Button } from "@leadline/ui/button";

export default function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 px-4 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Leadline</h1>
      <p className="text-muted-foreground">
        A CRM for the whole customer life. Phase 1 is being built: sign-in and customer records
        arrive in the next stages.
      </p>
      <div>
        <Button asChild>
          <a href="https://github.com/SneaXiiii/leadline/blob/main/docs/PLAN.md">See the plan</a>
        </Button>
      </div>
    </main>
  );
}
