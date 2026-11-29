import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

const fidget = import("@/fidget/FidgetApp");

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  const [view, setView] = useState<ReactNode>(null);

  useEffect(() => {
    let live = true;
    void fidget.then((mod) => {
      if (live) setView(<mod.FidgetApp />);
    });
    return () => {
      live = false;
    };
  }, []);

  return (
    <main className="fallroom-root">
      {view ?? <div className="fallroom-boot" />}
    </main>
  );
}
