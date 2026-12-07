import { LiveHealthWidget } from "@/components/LiveHealthWidget";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4 py-12">
      <LiveHealthWidget className="mx-auto" />
    </main>
  );
}
