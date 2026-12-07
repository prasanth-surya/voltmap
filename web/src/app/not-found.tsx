import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">No charger at this address</h1>
      <p className="mt-2 text-muted">It may have been merged with another listing, or the link is wrong.</p>
      <Link
        href="/"
        className="mt-6 inline-flex h-11 w-fit items-center rounded-xl bg-fg px-4 text-[15px] font-medium text-bg hover:bg-fg/85"
      >
        Open the map
      </Link>
    </main>
  );
}
