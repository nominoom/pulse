import { AuthForm } from "@/components/AuthForm";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ setup?: string }>;
}) {
  const params = await searchParams;
  const setupRequired = params.setup === "required";

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-12">
      <AuthForm setupRequired={setupRequired} />
    </main>
  );
}
