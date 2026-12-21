export default function AppShellLoading() {
  return (
    <main className="w-full max-w-[1400px] px-4 py-6 sm:px-7">
      <div className="h-7 w-48 animate-pulse rounded-lg bg-gray-200/80" />
      <div className="mt-5 h-36 animate-pulse rounded-2xl bg-white shadow-sm" />
      <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-36 animate-pulse rounded-2xl bg-white shadow-sm" />
        ))}
      </div>
    </main>
  );
}
