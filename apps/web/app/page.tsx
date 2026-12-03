import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
      <h1 className="max-w-xl text-3xl font-bold tracking-tight sm:text-4xl">JEE Physics Practice</h1>
      <p className="max-w-xl text-lg text-muted-foreground">
        Take a timed 30-question JEE Main physics test, explain your thinking, and get a next set built around
        exactly what you need to practise.
      </p>
      <Link href="/login" className={buttonVariants({ size: "lg" })}>
        Take the free diagnostic
      </Link>
    </main>
  );
}
